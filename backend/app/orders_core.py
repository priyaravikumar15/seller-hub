"""Order creation and lifecycle rules, shared by staff screens, stall billing and the public shop."""
import re

from fastapi import HTTPException

from . import stock
from .db import row, rows

FLOW = ["placed", "confirmed", "packed", "shipped", "out_for_delivery", "delivered"]


def clean_phone(phone: str) -> str:
    digits = re.sub(r"\D", "", phone or "")[-10:]
    if len(digits) != 10:
        raise HTTPException(400, "Enter a 10-digit mobile number")
    return digits


def upsert_customer(db, seller_id: int, name: str, phone: str, source: str, address="", city="", pincode="") -> int:
    phone = clean_phone(phone)
    name = (name or "").strip() or "Customer"
    r = row(db, """INSERT INTO customers (seller_id, name, phone, address, city, pincode, source_first_seen)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)
                   ON CONFLICT (seller_id, phone) DO UPDATE SET name = EXCLUDED.name,
                     address = COALESCE(NULLIF(EXCLUDED.address, ''), customers.address),
                     city = COALESCE(NULLIF(EXCLUDED.city, ''), customers.city),
                     pincode = COALESCE(NULLIF(EXCLUDED.pincode, ''), customers.pincode)
                   RETURNING id""", (seller_id, name, phone, address or "", city or "", pincode or "", source))
    return r["id"]


def next_number(db, seller_id: int, kind: str) -> str:
    if kind == "bill":
        r = row(db, "UPDATE sellers SET bill_seq = bill_seq + 1 WHERE id = %s RETURNING bill_seq AS n", (seller_id,))
        return f"B{r['n']}"
    r = row(db, "UPDATE sellers SET order_seq = order_seq + 1 WHERE id = %s RETURNING order_seq AS n, order_prefix", (seller_id,))
    return f"{r['order_prefix']}{r['n']}"


def build_items(db, seller_id: int, items: list[dict], only_live=False) -> list[dict]:
    if not items:
        raise HTTPException(400, "Add at least one item")
    merged: dict[int, int] = {}
    for it in items:
        q = int(it.get("quantity") or 0)
        if q <= 0:
            raise HTTPException(400, "Quantity must be at least 1")
        merged[int(it["product_id"])] = merged.get(int(it["product_id"]), 0) + q
    out = []
    for pid, q in merged.items():
        p = row(db, "SELECT * FROM products WHERE id = %s AND seller_id = %s", (pid, seller_id))
        if not p or (only_live and not p["is_live"]):
            raise HTTPException(400, "A product in this order is not available")
        out.append({"product": p, "quantity": q})
    return out


def create_order(db, seller_id, customer_id, source, items, *, status="placed", shipping_fee=0, payment_status="pending",
                 payment_method=None, advance_amount=0, notes="", event_id=None, location_id=None, number_kind="order",
                 user_id=None, event_note="") -> dict:
    number = next_number(db, seller_id, number_kind)
    subtotal = sum(float(i["product"]["selling_price"]) * i["quantity"] for i in items)
    total = subtotal + float(shipping_fee or 0)
    o = row(db, """INSERT INTO orders (seller_id, order_number, customer_id, source, status, subtotal, shipping_fee, total,
                   payment_status, payment_method, advance_amount, notes, event_id, location_id, delivered_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, CASE WHEN %s = 'delivered' THEN now() END)
                   RETURNING *""",
            (seller_id, number, customer_id, source, status, subtotal, shipping_fee or 0, total, payment_status, payment_method,
             advance_amount or 0, notes or "", event_id, location_id, status))
    for i in items:
        p = i["product"]
        db.execute("""INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, unit_cost)
                      VALUES (%s, %s, %s, %s, %s, %s)""",
                   (o["id"], p["id"], p["name"], i["quantity"], p["selling_price"], p["cost_price"]))
    add_event(db, o["id"], status, event_note, user_id)
    return o


def add_event(db, order_id, status, note="", user_id=None):
    db.execute("INSERT INTO order_events (order_id, status, note, created_by) VALUES (%s, %s, %s, %s)",
               (order_id, status, note or "", user_id))


def get_order(db, seller_id: int, order_id: int, lock=False) -> dict:
    o = row(db, "SELECT * FROM orders WHERE id = %s AND seller_id = %s" + (" FOR UPDATE" if lock else ""), (order_id, seller_id))
    if not o:
        raise HTTPException(404, "Order not found")
    return o


def order_items(db, order_id: int) -> list[dict]:
    return rows(db, "SELECT * FROM order_items WHERE order_id = %s ORDER BY id", (order_id,))


def online_location(db, seller_id: int, order: dict) -> int:
    return order["location_id"] or stock.location_id(db, seller_id, "online")


def accept(db, seller_id: int, order_id: int, user_id=None) -> None:
    o = get_order(db, seller_id, order_id, lock=True)
    if o["status"] != "placed":
        raise HTTPException(400, "Only new orders can be accepted")
    lid = online_location(db, seller_id, o)
    for it in order_items(db, order_id):
        if it["product_id"]:
            stock.reserve(db, seller_id, it["product_id"], lid, it["quantity"], o["order_number"], user_id)
    db.execute("UPDATE orders SET status = 'confirmed', location_id = %s WHERE id = %s", (lid, order_id))
    add_event(db, order_id, "confirmed", "Accepted, stock reserved", user_id)
    db.execute("UPDATE notifications SET is_read = TRUE WHERE seller_id = %s AND type = 'new_order' AND reference_id = %s",
               (seller_id, order_id))


def change_status(db, seller_id: int, order_id: int, new: str, *, courier_name="", tracking_id="", tracking_url="",
                  expected_delivery=None, note="", mark_paid=False, user_id=None) -> None:
    o = get_order(db, seller_id, order_id, lock=True)
    cur = o["status"]
    if new == cur:
        return
    if o["source"] == "stall":
        raise HTTPException(400, "Stall bills are already complete")
    lid = online_location(db, seller_id, o)
    items = [i for i in order_items(db, order_id) if i["product_id"]]

    if new == "confirmed" and cur == "placed":
        return accept(db, seller_id, order_id, user_id)
    if new == "declined":
        if cur != "placed":
            raise HTTPException(400, "Only new orders can be declined")
    elif new == "cancelled":
        if cur not in ("placed", "confirmed", "packed"):
            raise HTTPException(400, "Shipped orders cannot be cancelled. Mark them returned instead.")
        if cur in ("confirmed", "packed"):
            for it in items:
                stock.release(db, seller_id, it["product_id"], lid, it["quantity"], o["order_number"], user_id)
    elif new == "returned":
        if cur not in ("shipped", "out_for_delivery", "delivered"):
            raise HTTPException(400, "Only shipped or delivered orders can be returned")
        for it in items:
            stock.change_quantity(db, seller_id, it["product_id"], lid, it["quantity"], "order_returned", o["order_number"], user_id)
    elif new in FLOW:
        if cur not in FLOW or FLOW.index(new) != FLOW.index(cur) + 1:
            raise HTTPException(400, f"An order that is {cur.replace('_', ' ')} cannot move to {new.replace('_', ' ')}")
        if new == "shipped":
            if not courier_name.strip() or not tracking_id.strip():
                raise HTTPException(400, "Add the courier and tracking ID to mark as shipped")
            for it in items:
                stock.ship(db, it["product_id"], lid, it["quantity"])
            db.execute("""INSERT INTO shipments (order_id, courier_name, tracking_id, tracking_url, expected_delivery)
                          VALUES (%s, %s, %s, %s, %s)
                          ON CONFLICT (order_id) DO UPDATE SET courier_name = EXCLUDED.courier_name, tracking_id = EXCLUDED.tracking_id,
                          tracking_url = EXCLUDED.tracking_url, expected_delivery = EXCLUDED.expected_delivery, shipped_at = now()""",
                       (order_id, courier_name.strip(), tracking_id.strip(), tracking_url.strip() or None, expected_delivery))
            note = note or f"{courier_name.strip()} · {tracking_id.strip()}"
        if new == "delivered":
            db.execute("UPDATE orders SET delivered_at = now() WHERE id = %s", (order_id,))
            db.execute("UPDATE shipments SET delivered_at = now() WHERE order_id = %s", (order_id,))
            if mark_paid:
                db.execute("UPDATE orders SET payment_status = 'paid', advance_amount = 0 WHERE id = %s", (order_id,))
    else:
        raise HTTPException(400, "Unknown status")

    db.execute("UPDATE orders SET status = %s WHERE id = %s", (new, order_id))
    add_event(db, order_id, new, note, user_id)
    if new in ("declined", "cancelled"):
        db.execute("UPDATE notifications SET is_read = TRUE WHERE seller_id = %s AND type = 'new_order' AND reference_id = %s",
                   (seller_id, order_id))
