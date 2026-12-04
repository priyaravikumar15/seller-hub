import re
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .. import stock
from ..config import settings
from ..db import get_db, row, rows
from ..integrations import PublishError, publish_instagram, publish_whatsapp_catalog
from ..security import current_user, owner_only

router = APIRouter(prefix="/api/products", tags=["products"])

PRODUCT_SQL = """
SELECT p.*,
  COALESCE((SELECT SUM(s.quantity - s.reserved) FROM stock_levels s JOIN locations l ON l.id = s.location_id
            WHERE s.product_id = p.id AND l.type = 'online'), 0)::int AS online_available,
  COALESCE((SELECT SUM(s.quantity - s.reserved) FROM stock_levels s JOIN locations l ON l.id = s.location_id
            WHERE s.product_id = p.id AND l.type <> 'online'), 0)::int AS store_available,
  COALESCE((SELECT SUM(s.reserved) FROM stock_levels s WHERE s.product_id = p.id), 0)::int AS reserved,
  COALESCE((SELECT json_agg(json_build_object('channel', c.channel, 'status', c.status, 'error', c.error_message,
            'published_at', c.published_at) ORDER BY c.channel) FROM product_channels c WHERE c.product_id = p.id), '[]') AS channels
FROM products p
"""

ALLOWED_IMAGE = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}


class ProductIn(BaseModel):
    code: str = ""
    name: str = Field(min_length=2)
    category: str = "Other"
    description: str = ""
    cost_price: float = Field(default=0, ge=0)
    selling_price: float = Field(gt=0)
    low_stock_threshold: int = Field(default=5, ge=0)
    is_live: bool = True


class ProductCreate(ProductIn):
    online_qty: int = Field(default=0, ge=0)
    store_qty: int = Field(default=0, ge=0)


class PublishIn(BaseModel):
    channels: list[str]
    caption: str = ""


def get_product(db, seller_id: int, product_id: int) -> dict:
    p = row(db, PRODUCT_SQL + " WHERE p.id = %s AND p.seller_id = %s", (product_id, seller_id))
    if not p:
        raise HTTPException(404, "Product not found")
    return p


def _code(db, seller_id: int, wanted: str, category: str) -> str:
    code = re.sub(r"[^A-Za-z0-9-]", "", wanted.strip().upper())
    if code:
        return code
    prefix = (re.sub(r"[^A-Za-z]", "", category).upper() or "PR")[:2]
    n = row(db, "SELECT COUNT(*) + 1 AS n FROM products WHERE seller_id = %s", (seller_id,))["n"]
    while row(db, "SELECT 1 FROM products WHERE seller_id = %s AND code = %s", (seller_id, f"{prefix}{n:02d}")):
        n += 1
    return f"{prefix}{n:02d}"


@router.get("")
def list_products(q: str = "", category: str = "", user=Depends(current_user), db=Depends(get_db)):
    sql, params = PRODUCT_SQL + " WHERE p.seller_id = %s", [user["seller_id"]]
    if q:
        sql += " AND (p.name ILIKE %s OR p.code ILIKE %s)"
        params += [f"%{q}%", f"%{q}%"]
    if category:
        sql += " AND p.category = %s"
        params.append(category)
    return rows(db, sql + " ORDER BY p.created_at DESC, p.id DESC", params)


@router.get("/{product_id}")
def read_product(product_id: int, user=Depends(current_user), db=Depends(get_db)):
    return get_product(db, user["seller_id"], product_id)


@router.post("")
def create_product(body: ProductCreate, user=Depends(owner_only), db=Depends(get_db)):
    sid = user["seller_id"]
    code = _code(db, sid, body.code, body.category)
    if row(db, "SELECT 1 FROM products WHERE seller_id = %s AND code = %s", (sid, code)):
        raise HTTPException(400, f"Product code {code} already exists")
    p = row(db, """INSERT INTO products (seller_id, code, name, category, description, cost_price, selling_price,
                   low_stock_threshold, is_live) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
            (sid, code, body.name.strip(), body.category.strip() or "Other", body.description.strip(), body.cost_price,
             body.selling_price, body.low_stock_threshold, body.is_live))
    for loc_type, qty in (("online", body.online_qty), ("store", body.store_qty)):
        lid = stock.location_id(db, sid, loc_type)
        db.execute("INSERT INTO stock_levels (product_id, location_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (p["id"], lid))
        if qty:
            stock.change_quantity(db, sid, p["id"], lid, qty, "received", "Opening stock", user["id"])
    return get_product(db, sid, p["id"])


@router.put("/{product_id}")
def update_product(product_id: int, body: ProductIn, user=Depends(owner_only), db=Depends(get_db)):
    sid = user["seller_id"]
    current = get_product(db, sid, product_id)
    code = re.sub(r"[^A-Za-z0-9-]", "", body.code.strip().upper()) or current["code"]
    if code != current["code"] and row(db, "SELECT 1 FROM products WHERE seller_id = %s AND code = %s", (sid, code)):
        raise HTTPException(400, f"Product code {code} already exists")
    db.execute("""UPDATE products SET code = %s, name = %s, category = %s, description = %s, cost_price = %s, selling_price = %s,
                  low_stock_threshold = %s, is_live = %s WHERE id = %s AND seller_id = %s""",
               (code, body.name.strip(), body.category.strip() or "Other", body.description.strip(), body.cost_price,
                body.selling_price, body.low_stock_threshold, body.is_live, product_id, sid))
    db.execute("""INSERT INTO product_channels (product_id, channel, status, published_at) VALUES (%s, 'shop', %s, now())
                  ON CONFLICT (product_id, channel) DO UPDATE SET status = EXCLUDED.status, published_at = now()""",
               (product_id, "live" if body.is_live else "pending"))
    return get_product(db, sid, product_id)


@router.delete("/{product_id}")
def delete_product(product_id: int, user=Depends(owner_only), db=Depends(get_db)):
    r = row(db, "DELETE FROM products WHERE id = %s AND seller_id = %s RETURNING id", (product_id, user["seller_id"]))
    if not r:
        raise HTTPException(404, "Product not found")
    return {"ok": True}


@router.post("/{product_id}/photos")
async def upload_photo(product_id: int, file: UploadFile = File(...), user=Depends(owner_only), db=Depends(get_db)):
    sid = user["seller_id"]
    p = get_product(db, sid, product_id)
    ext = ALLOWED_IMAGE.get(file.content_type or "")
    if not ext:
        raise HTTPException(400, "Upload a JPEG, PNG or WebP image")
    data = await file.read()
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(400, "Image is larger than 5 MB")
    if len(p["photo_urls"]) >= 5:
        raise HTTPException(400, "A product can have up to 5 photos")
    folder = settings.UPLOAD_DIR / str(sid)
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"
    (folder / name).write_bytes(data)
    url = f"/uploads/{sid}/{name}"
    db.execute("UPDATE products SET photo_urls = array_append(photo_urls, %s) WHERE id = %s", (url, product_id))
    return get_product(db, sid, product_id)


@router.delete("/{product_id}/photos/{index}")
def delete_photo(product_id: int, index: int, user=Depends(owner_only), db=Depends(get_db)):
    p = get_product(db, user["seller_id"], product_id)
    urls = list(p["photo_urls"])
    if index < 0 or index >= len(urls):
        raise HTTPException(404, "Photo not found")
    urls.pop(index)
    db.execute("UPDATE products SET photo_urls = %s WHERE id = %s", (urls, product_id))
    return get_product(db, user["seller_id"], product_id)


@router.post("/{product_id}/publish")
def publish(product_id: int, body: PublishIn, user=Depends(owner_only), db=Depends(get_db)):
    sid = user["seller_id"]
    p = get_product(db, sid, product_id)
    seller = row(db, "SELECT * FROM sellers WHERE id = %s", (sid,))
    integ = {i["kind"]: i for i in rows(db, "SELECT * FROM integrations WHERE seller_id = %s", (sid,))}
    caption = body.caption.strip() or f"{p['name']} - Rs. {float(p['selling_price']):.0f}\n{seller['hashtags']}"
    results = []
    for ch in body.channels:
        if ch not in ("shop", "instagram", "whatsapp_catalog"):
            continue
        status, ext_id, err = "live", None, None
        try:
            if ch == "shop":
                db.execute("UPDATE products SET is_live = TRUE WHERE id = %s", (product_id,))
            elif seller["demo_integrations"]:
                status, ext_id = "simulated", f"demo-{uuid.uuid4().hex[:8]}"
            elif ch == "instagram":
                ext_id = publish_instagram(integ.get("instagram"), p, caption)
            else:
                ext_id = publish_whatsapp_catalog(integ.get("whatsapp"), p, seller)
        except PublishError as e:
            status, err = "failed", str(e)
        db.execute("""INSERT INTO product_channels (product_id, channel, status, external_id, error_message, published_at)
                      VALUES (%s, %s, %s, %s, %s, CASE WHEN %s <> 'failed' THEN now() END)
                      ON CONFLICT (product_id, channel) DO UPDATE SET status = EXCLUDED.status, external_id = EXCLUDED.external_id,
                      error_message = EXCLUDED.error_message, published_at = COALESCE(EXCLUDED.published_at, product_channels.published_at)""",
                   (product_id, ch, status, ext_id, err, status))
        results.append({"channel": ch, "status": status, "error": err})
    return {"results": results, "product": get_product(db, sid, product_id)}
