import re
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import orders_core as oc
from .. import stock
from ..db import get_db, row, rows
from ..security import current_user
from .orders import CustomerIn, ItemIn, order_detail

router = APIRouter(prefix="/api/stall", tags=["stall"])


class EventIn(BaseModel):
    name: str = Field(min_length=2)
    place: str = ""
    event_date: date | None = None


class BillIn(BaseModel):
    event_id: int | None = None
    customer: CustomerIn
    items: list[ItemIn]
    payment_method: str = "upi"
    client_ref: str = ""  # set by the app for bills saved offline, so a retry never creates a duplicate


@router.get("/events")
def list_events(user=Depends(current_user), db=Depends(get_db)):
    return rows(db, """SELECT e.*, COALESCE(SUM(o.total), 0) AS sales, COUNT(o.id)::int AS bills
                       FROM events e LEFT JOIN orders o ON o.event_id = e.id AND o.source = 'stall'
                       WHERE e.seller_id = %s GROUP BY e.id ORDER BY e.event_date DESC, e.id DESC""", (user["seller_id"],))


@router.post("/events")
def create_event(body: EventIn, user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    d = body.event_date or date.today()
    base = re.sub(r"[^a-z0-9]+", "-", body.name.lower()).strip("-")[:30] or "event"
    ref, n = base, 2
    while row(db, "SELECT 1 FROM events WHERE seller_id = %s AND ref_code = %s", (sid, ref)):
        ref, n = f"{base}-{n}", n + 1
    return row(db, "INSERT INTO events (seller_id, name, place, event_date, ref_code) VALUES (%s, %s, %s, %s, %s) RETURNING *",
               (sid, body.name.strip(), body.place.strip(), d, ref))


@router.get("/events/{event_id}/summary")
def event_summary(event_id: int, user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    ev = row(db, "SELECT * FROM events WHERE id = %s AND seller_id = %s", (event_id, sid))
    if not ev:
        raise HTTPException(404, "Event not found")
    totals = row(db, """SELECT COALESCE(SUM(total), 0) AS sales, COUNT(*)::int AS bills,
                          COALESCE(SUM(total) FILTER (WHERE payment_method = 'upi'), 0) AS upi,
                          COALESCE(SUM(total) FILTER (WHERE payment_method = 'cash'), 0) AS cash,
                          COALESCE(SUM(total) FILTER (WHERE payment_method = 'card'), 0) AS card
                        FROM orders WHERE event_id = %s AND source = 'stall'""", (event_id,))
    items = rows(db, """SELECT i.product_name, SUM(i.quantity)::int AS qty, SUM(i.quantity * i.unit_price) AS amount
                        FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.event_id = %s AND o.source = 'stall'
                        GROUP BY i.product_name ORDER BY qty DESC""", (event_id,))
    new_customers = row(db, """SELECT COUNT(DISTINCT o.customer_id)::int AS n FROM orders o JOIN customers c ON c.id = o.customer_id
                               WHERE o.event_id = %s AND c.source_first_seen = 'stall'
                               AND NOT EXISTS (SELECT 1 FROM orders o2 WHERE o2.customer_id = c.id AND o2.created_at < o.created_at
                                               AND o2.event_id IS DISTINCT FROM o.event_id)""", (event_id,))["n"]
    bills = rows(db, """SELECT o.id, o.order_number, o.total, o.payment_method, o.created_at, o.bill_sent, c.name AS customer_name,
                        (SELECT string_agg(i.product_name || ' ×' || i.quantity, ', ') FROM order_items i WHERE i.order_id = o.id) AS items_text
                        FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
                        WHERE o.event_id = %s AND o.source = 'stall' ORDER BY o.created_at DESC""", (event_id,))
    return {"event": ev, **totals, "items": items, "new_customers": new_customers, "bill_list": bills}


@router.post("/bills")
def create_bill(body: BillIn, user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    if body.payment_method not in ("upi", "cash", "card"):
        raise HTTPException(400, "Payment must be UPI, cash or card")
    if body.client_ref:
        dup = row(db, "SELECT id FROM orders WHERE seller_id = %s AND source = 'stall' AND notes = %s",
                  (sid, "ref:" + body.client_ref))
        if dup:
            return order_detail(dup["id"], user, db)
    if body.event_id and not row(db, "SELECT 1 FROM events WHERE id = %s AND seller_id = %s", (body.event_id, sid)):
        raise HTTPException(404, "Event not found")
    lid = stock.location_id(db, sid, "store")
    cid = oc.upsert_customer(db, sid, body.customer.name, body.customer.phone, "stall")
    items = oc.build_items(db, sid, [i.model_dump() for i in body.items])
    for it in items:  # check every item before anything is written
        lv = row(db, "SELECT quantity - reserved AS n FROM stock_levels WHERE product_id = %s AND location_id = %s",
                 (it["product"]["id"], lid))
        have = lv["n"] if lv else 0
        if have < it["quantity"]:
            raise HTTPException(400, f"Only {have} {it['product']['name']} in store / stall stock. Transfer more in Inventory.")
    o = oc.create_order(db, sid, cid, "stall", items, status="delivered", payment_status="paid", payment_method=body.payment_method,
                        event_id=body.event_id, location_id=lid, number_kind="bill", user_id=user["id"],
                        notes=("ref:" + body.client_ref) if body.client_ref else "", event_note="Stall bill")
    for it in items:
        stock.change_quantity(db, sid, it["product"]["id"], lid, -it["quantity"], "stall_sale", o["order_number"], user["id"])
    return order_detail(o["id"], user, db)
