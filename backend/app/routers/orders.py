from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import orders_core as oc
from ..db import get_db, row, rows
from ..security import current_user

router = APIRouter(prefix="/api", tags=["orders"])

LIST_SQL = """
SELECT o.id, o.order_number, o.source, o.status, o.total, o.payment_status, o.payment_method, o.advance_amount, o.created_at,
       o.delivered_at, o.event_id, c.name AS customer_name, c.phone AS customer_phone,
       (SELECT string_agg(i.product_name || CASE WHEN i.quantity > 1 THEN ' ×' || i.quantity ELSE '' END, ', ' ORDER BY i.id)
          FROM order_items i WHERE i.order_id = o.id) AS items_text,
       s.courier_name, s.tracking_id, s.expected_delivery
FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN shipments s ON s.order_id = o.id
"""


class CustomerIn(BaseModel):
    name: str = ""
    phone: str
    address: str = ""
    city: str = ""
    pincode: str = ""


class ItemIn(BaseModel):
    product_id: int
    quantity: int = Field(gt=0)


class OrderIn(BaseModel):
    customer: CustomerIn
    source: str = "whatsapp"
    items: list[ItemIn]
    shipping_fee: float = Field(default=0, ge=0)
    payment_status: str = "pending"
    payment_method: str | None = None
    advance_amount: float = Field(default=0, ge=0)
    notes: str = ""
    auto_confirm: bool = True


class StatusIn(BaseModel):
    status: str
    courier_name: str = ""
    tracking_id: str = ""
    tracking_url: str = ""
    expected_delivery: date | None = None
    note: str = ""
    mark_paid: bool = False


class PaymentIn(BaseModel):
    payment_status: str
    payment_method: str | None = None
    advance_amount: float = Field(default=0, ge=0)


def _check_payment(status: str, method: str | None):
    if status not in ("pending", "advance", "paid"):
        raise HTTPException(400, "Payment status must be pending, advance or paid")
    if method not in (None, "", "upi", "cash", "card"):
        raise HTTPException(400, "Payment method must be UPI, cash or card")


@router.get("/orders")
def list_orders(status: str = "", q: str = "", include_stall: bool = False, limit: int = 100,
                user=Depends(current_user), db=Depends(get_db)):
    sql, params = LIST_SQL + " WHERE o.seller_id = %s", [user["seller_id"]]
    if not include_stall:
        sql += " AND o.source <> 'stall'"
    if status == "in_transit":
        sql += " AND o.status IN ('shipped', 'out_for_delivery')"
    elif status:
        sql += " AND o.status = %s"
        params.append(status)
    if q:
        sql += """ AND (o.order_number ILIKE %s OR c.name ILIKE %s OR c.phone ILIKE %s OR s.tracking_id ILIKE %s
                   OR EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.product_name ILIKE %s))"""
        params += [f"%{q}%"] * 5
    sql += " ORDER BY o.created_at DESC, o.id DESC LIMIT %s"
    return rows(db, sql, params + [min(max(limit, 1), 500)])


@router.get("/orders/counts")
def order_counts(user=Depends(current_user), db=Depends(get_db)):
    r = rows(db, "SELECT status, COUNT(*)::int AS n FROM orders WHERE seller_id = %s AND source <> 'stall' GROUP BY status",
             (user["seller_id"],))
    return {x["status"]: x["n"] for x in r}


@router.get("/orders/{order_id}")
def order_detail(order_id: int, user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    o = row(db, LIST_SQL + " WHERE o.id = %s AND o.seller_id = %s", (order_id, sid))
    if not o:
        raise HTTPException(404, "Order not found")
    full = oc.get_order(db, sid, order_id)
    o.update({"subtotal": full["subtotal"], "shipping_fee": full["shipping_fee"], "notes": full["notes"],
              "bill_sent": full["bill_sent"]})
    o["customer"] = row(db, "SELECT * FROM customers WHERE id = %s", (full["customer_id"],)) if full["customer_id"] else None
    o["items"] = oc.order_items(db, order_id)
    o["events"] = rows(db, """SELECT e.status, e.note, e.created_at, u.name AS user_name FROM order_events e
                              LEFT JOIN users u ON u.id = e.created_by WHERE e.order_id = %s ORDER BY e.created_at, e.id""", (order_id,))
    o["shipment"] = row(db, "SELECT * FROM shipments WHERE order_id = %s", (order_id,))
    return o


@router.post("/orders")
def create_order(body: OrderIn, user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    if body.source not in ("instagram", "whatsapp", "phone", "shop"):
        raise HTTPException(400, "Source must be Instagram, WhatsApp, phone or shop")
    _check_payment(body.payment_status, body.payment_method)
    cid = oc.upsert_customer(db, sid, body.customer.name, body.customer.phone, body.source,
                             body.customer.address, body.customer.city, body.customer.pincode)
    items = oc.build_items(db, sid, [i.model_dump() for i in body.items])
    o = oc.create_order(db, sid, cid, body.source, items, shipping_fee=body.shipping_fee, payment_status=body.payment_status,
                        payment_method=body.payment_method or None, advance_amount=body.advance_amount, notes=body.notes,
                        user_id=user["id"], event_note="Added manually")
    if body.auto_confirm:
        oc.accept(db, sid, o["id"], user["id"])
    return order_detail(o["id"], user, db)


@router.post("/orders/{order_id}/accept")
def accept_order(order_id: int, user=Depends(current_user), db=Depends(get_db)):
    oc.accept(db, user["seller_id"], order_id, user["id"])
    return order_detail(order_id, user, db)


@router.post("/orders/{order_id}/status")
def set_status(order_id: int, body: StatusIn, user=Depends(current_user), db=Depends(get_db)):
    oc.change_status(db, user["seller_id"], order_id, body.status, courier_name=body.courier_name, tracking_id=body.tracking_id,
                     tracking_url=body.tracking_url, expected_delivery=body.expected_delivery, note=body.note,
                     mark_paid=body.mark_paid, user_id=user["id"])
    return order_detail(order_id, user, db)


@router.post("/orders/{order_id}/payment")
def set_payment(order_id: int, body: PaymentIn, user=Depends(current_user), db=Depends(get_db)):
    _check_payment(body.payment_status, body.payment_method)
    o = oc.get_order(db, user["seller_id"], order_id)
    adv = body.advance_amount if body.payment_status == "advance" else 0
    if adv > float(o["total"]):
        raise HTTPException(400, "Advance cannot be more than the order total")
    db.execute("UPDATE orders SET payment_status = %s, payment_method = COALESCE(%s, payment_method), advance_amount = %s WHERE id = %s",
               (body.payment_status, body.payment_method or None, adv, order_id))
    return order_detail(order_id, user, db)


@router.post("/orders/{order_id}/bill-sent")
def bill_sent(order_id: int, user=Depends(current_user), db=Depends(get_db)):
    oc.get_order(db, user["seller_id"], order_id)
    db.execute("UPDATE orders SET bill_sent = TRUE WHERE id = %s", (order_id,))
    return {"ok": True}


@router.get("/customers")
def customers(q: str = "", phone: str = "", user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    if phone:
        digits = "".join(ch for ch in phone if ch.isdigit())[-10:]
        return rows(db, "SELECT * FROM customers WHERE seller_id = %s AND phone = %s", (sid, digits))
    return rows(db, """SELECT c.*, (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id)::int AS orders_count
                       FROM customers c WHERE c.seller_id = %s AND (c.name ILIKE %s OR c.phone ILIKE %s)
                       ORDER BY c.created_at DESC LIMIT 50""", (sid, f"%{q}%", f"%{q}%"))
