"""Stock rules shared by inventory, orders and stall billing.

Each product has one row per location in stock_levels: quantity (pieces on hand) and
reserved (pieces promised to accepted orders that have not shipped yet).
available = quantity - reserved. stock_movements.change records changes in AVAILABLE stock.
"""
from fastapi import HTTPException

from .db import row


def location_id(db, seller_id: int, loc_type: str) -> int:
    r = row(db, "SELECT id FROM locations WHERE seller_id = %s AND type = %s ORDER BY id LIMIT 1", (seller_id, loc_type))
    if not r:
        raise HTTPException(400, f"No {loc_type} stock location is set up")
    return r["id"]


def check_location(db, seller_id: int, loc_id: int) -> None:
    if not row(db, "SELECT 1 FROM locations WHERE id = %s AND seller_id = %s", (loc_id, seller_id)):
        raise HTTPException(404, "Location not found")


def product(db, seller_id: int, product_id: int) -> dict:
    p = row(db, "SELECT * FROM products WHERE id = %s AND seller_id = %s", (product_id, seller_id))
    if not p:
        raise HTTPException(404, "Product not found")
    return p


def _level(db, product_id: int, loc_id: int) -> dict:
    db.execute("INSERT INTO stock_levels (product_id, location_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
               (product_id, loc_id))
    return row(db, "SELECT * FROM stock_levels WHERE product_id = %s AND location_id = %s FOR UPDATE",
               (product_id, loc_id))


def log_move(db, seller_id, product_id, loc_id, change, reason, reference="", user_id=None):
    db.execute(
        "INSERT INTO stock_movements (seller_id, product_id, location_id, change, reason, reference, created_by) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (seller_id, product_id, loc_id, change, reason, reference or "", user_id))


def change_quantity(db, seller_id, product_id, loc_id, change, reason, reference="", user_id=None) -> dict:
    """Add (positive) or remove (negative) pieces on hand. Never lets available stock go below zero."""
    p = product(db, seller_id, product_id)
    lv = _level(db, product_id, loc_id)
    available = lv["quantity"] - lv["reserved"]
    if available + change < 0:
        raise HTTPException(400, f"Not enough stock for {p['name']}: only {available} available")
    db.execute("UPDATE stock_levels SET quantity = quantity + %s WHERE id = %s", (change, lv["id"]))
    if change:
        log_move(db, seller_id, product_id, loc_id, change, reason, reference, user_id)
    check_low_stock(db, seller_id, p)
    return p


def reserve(db, seller_id, product_id, loc_id, qty, reference, user_id=None):
    p = product(db, seller_id, product_id)
    lv = _level(db, product_id, loc_id)
    available = lv["quantity"] - lv["reserved"]
    if available < qty:
        raise HTTPException(400, f"Not enough stock for {p['name']}: only {available} available")
    db.execute("UPDATE stock_levels SET reserved = reserved + %s WHERE id = %s", (qty, lv["id"]))
    log_move(db, seller_id, product_id, loc_id, -qty, "order_reserved", reference, user_id)
    check_low_stock(db, seller_id, p)


def release(db, seller_id, product_id, loc_id, qty, reference, user_id=None):
    lv = _level(db, product_id, loc_id)
    give_back = min(qty, lv["reserved"])
    db.execute("UPDATE stock_levels SET reserved = reserved - %s WHERE id = %s", (give_back, lv["id"]))
    if give_back:
        log_move(db, seller_id, product_id, loc_id, give_back, "order_cancelled", reference, user_id)


def ship(db, product_id, loc_id, qty):
    """Reserved pieces leave the shelf. Available stock does not change, so nothing is logged."""
    lv = _level(db, product_id, loc_id)
    take = min(qty, lv["reserved"])
    db.execute("UPDATE stock_levels SET quantity = quantity - %s, reserved = reserved - %s WHERE id = %s",
               (take, take, lv["id"]))


def check_low_stock(db, seller_id: int, p: dict) -> None:
    r = row(db, "SELECT COALESCE(SUM(quantity - reserved), 0) AS avail FROM stock_levels WHERE product_id = %s", (p["id"],))
    if r["avail"] > p["low_stock_threshold"]:
        return
    exists = row(db, "SELECT 1 FROM notifications WHERE seller_id = %s AND type = 'low_stock' AND reference_id = %s "
                     "AND is_read = FALSE", (seller_id, p["id"]))
    if not exists:
        db.execute("INSERT INTO notifications (seller_id, type, title, body, reference_id) VALUES (%s, 'low_stock', %s, %s, %s)",
                   (seller_id, f"Low stock: {p['name']}", f"{r['avail']} pieces left in total", p["id"]))

