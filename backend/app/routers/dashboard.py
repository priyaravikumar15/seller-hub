from fastapi import APIRouter, Depends
from pydantic import BaseModel

from ..db import get_db, row, rows
from ..security import current_user
from .orders import LIST_SQL

router = APIRouter(prefix="/api", tags=["dashboard"])

TZ = "Asia/Kolkata"
SALE_TIME = f"(COALESCE(o.delivered_at, o.created_at) AT TIME ZONE '{TZ}')"
TODAY = f"(now() AT TIME ZONE '{TZ}')"


class ReadIn(BaseModel):
    ids: list[int] = []


def _flag_delays(db, sid: int) -> None:
    db.execute("""INSERT INTO notifications (seller_id, type, title, body, reference_id)
                  SELECT o.seller_id, 'delivery_delay', 'Delayed: ' || o.order_number,
                         s.courier_name || ' · ' || s.tracking_id || ' · expected ' || to_char(s.expected_delivery, 'DD Mon'), o.id
                  FROM orders o JOIN shipments s ON s.order_id = o.id
                  WHERE o.seller_id = %s AND o.status IN ('shipped', 'out_for_delivery')
                    AND s.expected_delivery < (now() AT TIME ZONE 'Asia/Kolkata')::date
                    AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.seller_id = o.seller_id
                                    AND n.type = 'delivery_delay' AND n.reference_id = o.id)""", (sid,))


@router.get("/dashboard")
def dashboard(user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    _flag_delays(db, sid)
    t = row(db, f"""
      SELECT
        COALESCE(SUM(o.total) FILTER (WHERE {SALE_TIME}::date = {TODAY}::date), 0) AS sales_today,
        COALESCE(SUM(o.total) FILTER (WHERE date_trunc('month', {SALE_TIME}) = date_trunc('month', {TODAY})), 0) AS sales_month,
        COALESCE(SUM(o.total) FILTER (WHERE date_trunc('month', {SALE_TIME}) = date_trunc('month', {TODAY}) - interval '1 month'
                 AND extract(day FROM {SALE_TIME}) <= extract(day FROM {TODAY})), 0) AS sales_last_month_same_days,
        COALESCE(SUM(o.total) FILTER (WHERE o.source = 'stall' AND date_trunc('month', {SALE_TIME}) = date_trunc('month', {TODAY})), 0)
          AS stall_month
      FROM orders o WHERE o.seller_id = %s AND o.status = 'delivered'""", (sid,))
    c = row(db, """
      SELECT COUNT(*) FILTER (WHERE status = 'placed')::int AS new_orders,
             COUNT(*) FILTER (WHERE status IN ('confirmed', 'packed'))::int AS to_ship,
             COUNT(*) FILTER (WHERE status IN ('shipped', 'out_for_delivery'))::int AS in_transit,
             COALESCE(SUM(total - CASE WHEN payment_status = 'advance' THEN advance_amount ELSE 0 END)
                      FILTER (WHERE payment_status <> 'paid' AND status NOT IN ('cancelled', 'declined', 'returned')), 0) AS payments_due
      FROM orders WHERE seller_id = %s AND source <> 'stall'""", (sid,))
    delayed = row(db, """SELECT COUNT(*)::int AS n FROM orders o JOIN shipments s ON s.order_id = o.id
                         WHERE o.seller_id = %s AND o.status IN ('shipped', 'out_for_delivery')
                         AND s.expected_delivery < (now() AT TIME ZONE 'Asia/Kolkata')::date""", (sid,))["n"]
    low = rows(db, """SELECT p.id, p.name, p.code, p.low_stock_threshold,
                        COALESCE((SELECT SUM(s.quantity - s.reserved) FROM stock_levels s WHERE s.product_id = p.id), 0)::int AS available
                      FROM products p WHERE p.seller_id = %s
                      AND COALESCE((SELECT SUM(s.quantity - s.reserved) FROM stock_levels s WHERE s.product_id = p.id), 0)
                          <= p.low_stock_threshold
                      ORDER BY available, p.name""", (sid,))
    new_list = rows(db, LIST_SQL + " WHERE o.seller_id = %s AND o.status = 'placed' ORDER BY o.created_at DESC LIMIT 20", (sid,))
    recent = rows(db, LIST_SQL + " WHERE o.seller_id = %s ORDER BY o.created_at DESC, o.id DESC LIMIT 6", (sid,))
    return {**t, **c, "delayed": delayed, "low_stock": low, "new_order_list": new_list, "recent": recent}


@router.get("/reports")
def reports(period: str = "month", user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    if period == "30d":
        since = f"{TODAY} - interval '30 days'"
    elif period == "year":
        since = f"date_trunc('year', {TODAY})"
    else:
        period, since = "month", f"date_trunc('month', {TODAY})"
    monthly = rows(db, f"""
      WITH m AS (SELECT generate_series(date_trunc('month', {TODAY}) - interval '5 months', date_trunc('month', {TODAY}),
                                        interval '1 month') AS month)
      SELECT to_char(m.month, 'Mon') AS label,
             COALESCE(SUM(o.total) FILTER (WHERE o.source <> 'stall'), 0) AS online,
             COALESCE(SUM(o.total) FILTER (WHERE o.source = 'stall'), 0) AS stall,
             COUNT(o.id)::int AS orders
      FROM m LEFT JOIN orders o ON o.seller_id = %s AND o.status = 'delivered'
           AND date_trunc('month', {SALE_TIME}) = m.month
      GROUP BY m.month ORDER BY m.month""", (sid,))
    summary = row(db, f"""
      SELECT COALESCE(SUM(i.quantity * i.unit_price), 0) AS revenue,
             COALESCE(SUM(i.quantity * (i.unit_price - i.unit_cost)), 0) AS profit,
             COUNT(DISTINCT o.id)::int AS orders, COALESCE(SUM(i.quantity), 0)::int AS pieces
      FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE o.seller_id = %s AND o.status = 'delivered' AND {SALE_TIME} >= {since}""", (sid,))
    by_source = rows(db, f"""SELECT o.source, COALESCE(SUM(o.total), 0) AS amount, COUNT(*)::int AS orders
                             FROM orders o WHERE o.seller_id = %s AND o.status = 'delivered' AND {SALE_TIME} >= {since}
                             GROUP BY o.source ORDER BY amount DESC""", (sid,))
    top = rows(db, f"""SELECT i.product_name, SUM(i.quantity)::int AS qty, SUM(i.quantity * i.unit_price) AS amount
                       FROM order_items i JOIN orders o ON o.id = i.order_id
                       WHERE o.seller_id = %s AND o.status NOT IN ('cancelled', 'declined', 'returned')
                         AND (o.created_at AT TIME ZONE '{TZ}') >= {since}
                       GROUP BY i.product_name ORDER BY qty DESC, amount DESC LIMIT 8""", (sid,))
    events = rows(db, """SELECT e.name, e.place, e.event_date, e.qr_scans, COALESCE(SUM(o.total), 0) AS sales, COUNT(o.id)::int AS bills
                         FROM events e LEFT JOIN orders o ON o.event_id = e.id AND o.source = 'stall'
                         WHERE e.seller_id = %s GROUP BY e.id ORDER BY sales DESC LIMIT 5""", (sid,))
    repeat = row(db, """SELECT COUNT(*)::int AS n FROM (SELECT customer_id FROM orders WHERE seller_id = %s
                        AND status NOT IN ('cancelled', 'declined') AND customer_id IS NOT NULL
                        GROUP BY customer_id HAVING COUNT(*) >= 2) x""", (sid,))["n"]
    customers = row(db, "SELECT COUNT(*)::int AS n FROM customers WHERE seller_id = %s", (sid,))["n"]
    return {"period": period, "monthly": monthly, "summary": summary, "by_source": by_source, "top_products": top,
            "events": events, "repeat_customers": repeat, "customers": customers}


@router.get("/reports/orders.csv")
def orders_csv(user=Depends(current_user), db=Depends(get_db)):
    import csv
    import io

    from fastapi.responses import StreamingResponse
    data = rows(db, LIST_SQL + " WHERE o.seller_id = %s ORDER BY o.created_at DESC", (user["seller_id"],))
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["order", "date", "customer", "phone", "source", "items", "total", "payment", "status", "courier", "tracking"])
    for o in data:
        w.writerow([o["order_number"], o["created_at"].strftime("%Y-%m-%d %H:%M"), o["customer_name"], o["customer_phone"],
                    o["source"], o["items_text"], o["total"], o["payment_status"], o["status"], o["courier_name"] or "",
                    o["tracking_id"] or ""])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=orders.csv"})


@router.get("/notifications")
def notifications(user=Depends(current_user), db=Depends(get_db)):
    sid = user["seller_id"]
    items = rows(db, "SELECT * FROM notifications WHERE seller_id = %s ORDER BY created_at DESC, id DESC LIMIT 40", (sid,))
    unread = row(db, "SELECT COUNT(*)::int AS n FROM notifications WHERE seller_id = %s AND is_read = FALSE", (sid,))["n"]
    latest_new = row(db, "SELECT MAX(id) AS id FROM notifications WHERE seller_id = %s AND type = 'new_order'", (sid,))["id"]
    return {"items": items, "unread": unread, "latest_new_order_id": latest_new}


@router.post("/notifications/read")
def mark_read(body: ReadIn, user=Depends(current_user), db=Depends(get_db)):
    if body.ids:
        db.execute("UPDATE notifications SET is_read = TRUE WHERE seller_id = %s AND id = ANY(%s)", (user["seller_id"], body.ids))
    else:
        db.execute("UPDATE notifications SET is_read = TRUE WHERE seller_id = %s", (user["seller_id"],))
    return {"ok": True}
