"""Customer-facing shop page. No login."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import orders_core as oc
from ..db import get_db, row, rows

router = APIRouter(prefix="/api/public", tags=["public"])


class PublicItem(BaseModel):
    product_id: int
    quantity: int = Field(gt=0, le=20)


class PublicOrder(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    phone: str
    address: str = Field(min_length=5, max_length=300)
    city: str = Field(default="", max_length=60)
    pincode: str = Field(default="", max_length=10)
    note: str = Field(default="", max_length=300)
    items: list[PublicItem] = Field(min_length=1, max_length=20)


def _seller(db, slug: str) -> dict:
    s = row(db, """SELECT id, business_name, shop_slug, logo_url, whatsapp_number, instagram_handle, address
                   FROM sellers WHERE shop_slug = %s""", (slug.lower(),))
    if not s:
        raise HTTPException(404, "Shop not found")
    return s


def _available(db, product_id: int) -> int:
    r = row(db, """SELECT COALESCE(SUM(s.quantity - s.reserved), 0)::int AS n FROM stock_levels s
                   JOIN locations l ON l.id = s.location_id WHERE s.product_id = %s AND l.type = 'online'""", (product_id,))
    return r["n"]


@router.get("/shop/{slug}")
def shop(slug: str, ref: str = "", db=Depends(get_db)):
    s = _seller(db, slug)
    if ref:
        db.execute("UPDATE events SET qr_scans = qr_scans + 1 WHERE seller_id = %s AND ref_code = %s", (s["id"], ref[:60]))
    products = rows(db, """
        SELECT p.id, p.name, p.category, p.description, p.selling_price, p.photo_urls, x.available
        FROM products p
        JOIN LATERAL (SELECT COALESCE(SUM(st.quantity - st.reserved), 0)::int AS available FROM stock_levels st
                      JOIN locations l ON l.id = st.location_id WHERE st.product_id = p.id AND l.type = 'online') x ON TRUE
        WHERE p.seller_id = %s AND p.is_live AND x.available > 0
        ORDER BY p.created_at DESC, p.id DESC""", (s["id"],))
    s.pop("id")
    return {"seller": s, "products": products}


@router.post("/shop/{slug}/orders")
def place_order(slug: str, body: PublicOrder, db=Depends(get_db)):
    s = _seller(db, slug)
    items = oc.build_items(db, s["id"], [i.model_dump() for i in body.items], only_live=True)
    for it in items:
        avail = _available(db, it["product"]["id"])
        if avail < it["quantity"]:
            raise HTTPException(400, f"Only {avail} of {it['product']['name']} left")
    cid = oc.upsert_customer(db, s["id"], body.name, body.phone, "shop", body.address, body.city, body.pincode)
    o = oc.create_order(db, s["id"], cid, "shop", items, notes=body.note, event_note="Placed on shop page")
    db.execute("""INSERT INTO notifications (seller_id, type, title, body, reference_id) VALUES (%s, 'new_order', %s, %s, %s)""",
               (s["id"], f"New order {o['order_number']}", f"{body.name.strip()} · shop page · Rs. {float(o['total']):.0f}", o["id"]))
    return {"order_number": o["order_number"], "total": o["total"], "whatsapp_number": s["whatsapp_number"],
            "business_name": s["business_name"]}
