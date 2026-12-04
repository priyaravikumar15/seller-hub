import csv
import io
import re

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .. import stock
from ..db import get_db, row, rows
from ..security import current_user, owner_only

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

REQUIRED = ["code", "name", "category", "selling_price", "cost_price", "online_qty", "store_qty"]
TEMPLATE = ("code,name,category,selling_price,cost_price,online_qty,store_qty,description,low_stock_threshold\n"
            "KE01,Kundan drop earrings,Earrings,449,180,10,0,,5\n"
            "RG21,Rose gold ring,Rings,249,90,20,5,Adjustable size,5\n")


class ReceiveIn(BaseModel):
    product_id: int
    location_id: int
    quantity: int = Field(gt=0)
    note: str = ""


class TransferIn(BaseModel):
    product_id: int
    from_location_id: int
    to_location_id: int
    quantity: int = Field(gt=0)


class AdjustIn(BaseModel):
    product_id: int
    location_id: int
    change: int
    note: str = Field(min_length=2)


@router.get("")
def inventory(user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    locations = rows(db, "SELECT id, name, type FROM locations WHERE seller_id = %s ORDER BY id", (sid,))
    products = rows(db, """
        SELECT p.id, p.code, p.name, p.category, p.cost_price, p.selling_price, p.low_stock_threshold, p.is_live,
          COALESCE((SELECT json_agg(json_build_object('location_id', s.location_id, 'quantity', s.quantity, 'reserved', s.reserved))
                    FROM stock_levels s WHERE s.product_id = p.id), '[]') AS levels
        FROM products p WHERE p.seller_id = %s ORDER BY p.category, p.name""", (sid,))
    return {"locations": locations, "products": products}


@router.post("/receive")
def receive(body: ReceiveIn, user=Depends(current_user), db=Depends(get_db)):
    stock.check_location(db, user["seller_id"], body.location_id)
    stock.change_quantity(db, user["seller_id"], body.product_id, body.location_id, body.quantity, "received",
                          body.note.strip() or "Stock received", user["id"])
    return {"ok": True}


@router.post("/transfer")
def transfer(body: TransferIn, user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    if body.from_location_id == body.to_location_id:
        raise HTTPException(400, "Pick two different locations")
    stock.check_location(db, sid, body.from_location_id)
    stock.check_location(db, sid, body.to_location_id)
    stock.change_quantity(db, sid, body.product_id, body.from_location_id, -body.quantity, "transfer", "Transferred out", user["id"])
    stock.change_quantity(db, sid, body.product_id, body.to_location_id, body.quantity, "transfer", "Transferred in", user["id"])
    return {"ok": True}


@router.post("/adjust")
def adjust(body: AdjustIn, user=Depends(owner_only), db=Depends(get_db)):
    stock.check_location(db, user["seller_id"], body.location_id)
    if body.change == 0:
        raise HTTPException(400, "Enter a change other than 0")
    stock.change_quantity(db, user["seller_id"], body.product_id, body.location_id, body.change, "adjustment",
                          body.note.strip(), user["id"])
    return {"ok": True}


@router.get("/movements")
def movements(product_id: int | None = None, limit: int = 50, user=Depends(current_user), db=Depends(get_db)):
    sql = """SELECT m.id, m.change, m.reason, m.reference, m.created_at, p.name AS product_name, p.code,
                    l.name AS location_name, u.name AS user_name
             FROM stock_movements m JOIN products p ON p.id = m.product_id
             LEFT JOIN locations l ON l.id = m.location_id LEFT JOIN users u ON u.id = m.created_by
             WHERE m.seller_id = %s"""
    params = [user["seller_id"]]
    if product_id:
        sql += " AND m.product_id = %s"
        params.append(product_id)
    return rows(db, sql + " ORDER BY m.created_at DESC, m.id DESC LIMIT %s", params + [min(max(limit, 1), 500)])


@router.get("/template")
def template():
    return StreamingResponse(iter([TEMPLATE]), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=inventory-template.csv"})


@router.get("/export")
def export(user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    data = rows(db, """
        SELECT p.code, p.name, p.category, p.selling_price, p.cost_price,
          COALESCE(SUM(s.quantity) FILTER (WHERE l.type = 'online'), 0) AS online_qty,
          COALESCE(SUM(s.quantity) FILTER (WHERE l.type <> 'online'), 0) AS store_qty,
          COALESCE(SUM(s.reserved), 0) AS reserved, p.description, p.low_stock_threshold
        FROM products p LEFT JOIN stock_levels s ON s.product_id = p.id LEFT JOIN locations l ON l.id = s.location_id
        WHERE p.seller_id = %s GROUP BY p.id ORDER BY p.code""", (sid,))
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["code", "name", "category", "selling_price", "cost_price", "online_qty", "store_qty", "reserved",
                "description", "low_stock_threshold"])
    for r in data:
        w.writerow([r["code"], r["name"], r["category"], r["selling_price"], r["cost_price"], r["online_qty"], r["store_qty"],
                    r["reserved"], r["description"], r["low_stock_threshold"]])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=inventory.csv"})


def _read_table(filename: str, data: bytes, text: str) -> list[list[str]]:
    if data and filename.lower().endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook
        ws = load_workbook(io.BytesIO(data), read_only=True, data_only=True).active
        return [["" if c is None else str(c) for c in r] for r in ws.iter_rows(values_only=True)]
    if data:
        text = data.decode("utf-8-sig", errors="replace")
    return list(csv.reader(io.StringIO(text.strip())))


def _num(v: str, kind=float):
    v = (v or "").strip().replace(",", "").replace("₹", "")
    if v == "":
        return None
    n = kind(float(v))  # raises ValueError for text
    if n < 0:
        raise ValueError
    return n


@router.post("/bulk")
async def bulk_upload(file: UploadFile | None = File(None), text: str = Form(""), mode: str = Form("add"),
                      dry_run: bool = Form(True), user=Depends(owner_only), db=Depends(get_db)):
    """Preview (dry_run=true) or import products and stock from CSV / Excel. Rows are matched by code."""
    sid = user["seller_id"]
    if mode not in ("add", "set"):
        raise HTTPException(400, "Mode must be add or set")
    data = await file.read() if file else b""
    table = _read_table(file.filename if file else "", data, text)
    table = [r for r in table if any((c or "").strip() for c in r)]
    if len(table) < 2:
        raise HTTPException(400, "Add a header row and at least one product row")
    header = [re.sub(r"\s+", "_", (h or "").strip().lower()) for h in table[0]]
    missing = [c for c in REQUIRED if c not in header]
    if missing:
        raise HTTPException(400, "Missing columns: " + ", ".join(missing))

    on_loc, st_loc = stock.location_id(db, sid, "online"), stock.location_id(db, sid, "store")
    existing = {r["code"].upper(): r for r in rows(db, "SELECT * FROM products WHERE seller_id = %s", (sid,))}
    seen, preview, imported = set(), [], {"new": 0, "updated": 0}

    for n, raw in enumerate(table[1:], start=2):
        rec = {h: (raw[i].strip() if i < len(raw) and raw[i] is not None else "") for i, h in enumerate(header)}
        code = re.sub(r"[^A-Za-z0-9-]", "", rec["code"].upper())
        errors = []
        if not code:
            errors.append("code is missing")
        elif code in seen:
            errors.append("code repeated in file")
        seen.add(code)
        nums = {}
        for k, kind in (("selling_price", float), ("cost_price", float), ("online_qty", int), ("store_qty", int),
                        ("low_stock_threshold", int)):
            try:
                nums[k] = _num(rec.get(k, ""), kind)
            except ValueError:
                errors.append(f"{k} must be a number 0 or more")
        ex = existing.get(code)
        if not ex and not rec["name"]:
            errors.append("name is missing")
        if nums.get("selling_price") == 0:
            errors.append("selling_price must be more than 0")
        elif not ex and not nums.get("selling_price"):
            errors.append("selling_price is missing")
        result = "error" if errors else ("update" if ex else "new")
        preview.append({"row": n, "code": code, "name": rec["name"] or (ex["name"] if ex else ""),
                        "online_qty": nums.get("online_qty") or 0, "store_qty": nums.get("store_qty") or 0,
                        "result": result, "errors": errors})
        if dry_run or errors:
            continue

        if ex:
            pid = ex["id"]
            db.execute("""UPDATE products SET name = COALESCE(NULLIF(%s, ''), name), category = COALESCE(NULLIF(%s, ''), category),
                          description = COALESCE(NULLIF(%s, ''), description), selling_price = COALESCE(%s, selling_price),
                          cost_price = COALESCE(%s, cost_price), low_stock_threshold = COALESCE(%s, low_stock_threshold)
                          WHERE id = %s""",
                       (rec["name"], rec["category"], rec.get("description", ""), nums["selling_price"], nums["cost_price"],
                        nums["low_stock_threshold"], pid))
            imported["updated"] += 1
        else:
            pid = row(db, """INSERT INTO products (seller_id, code, name, category, description, cost_price, selling_price,
                             low_stock_threshold, is_live) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, TRUE) RETURNING id""",
                      (sid, code, rec["name"], rec["category"] or "Other", rec.get("description", ""), nums["cost_price"] or 0,
                       nums["selling_price"], nums["low_stock_threshold"] if nums["low_stock_threshold"] is not None else 5))["id"]
            db.execute("""INSERT INTO product_channels (product_id, channel, status, published_at) VALUES (%s, 'shop', 'live', now())
                          ON CONFLICT DO NOTHING""", (pid,))
            imported["new"] += 1

        for lid, qty in ((on_loc, nums["online_qty"]), (st_loc, nums["store_qty"])):
            if qty is None:
                continue
            lv = row(db, "SELECT quantity, reserved FROM stock_levels WHERE product_id = %s AND location_id = %s", (pid, lid))
            have = lv["quantity"] if lv else 0
            change = qty - have if mode == "set" else qty
            if mode == "set" and lv and qty < lv["reserved"]:
                change = lv["reserved"] - have  # never drop below what is promised to orders
            if change:
                stock.change_quantity(db, sid, pid, lid, change, "bulk_upload", "Bulk upload", user["id"])

    counts = {k: sum(1 for p in preview if p["result"] == k) for k in ("new", "update", "error")}
    return {"dry_run": dry_run, "mode": mode, "rows": preview, "counts": counts, "imported": imported}
