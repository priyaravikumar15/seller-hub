"""Publishing products to Instagram and the WhatsApp Business catalogue.

When the seller's "demo_integrations" setting is on, publishing is simulated so the app can be
shown to clients without Meta accounts. Turn it off and connect real accounts in Settings to post.

Real calls use Meta's Graph API. You need:
  * Instagram: an Instagram Business/Creator account, its IG user ID and a long-lived access token.
  * WhatsApp: a Meta commerce catalogue ID connected to the WhatsApp Business account, plus a token
    with catalog_management permission.
Meta changes these APIs from time to time: check developers.facebook.com before going live.
Images must be reachable on a public https URL (set PUBLIC_BASE_URL).
"""
import json
import urllib.error
import urllib.parse
import urllib.request

from .config import settings


class PublishError(Exception):
    pass


def _graph(path: str, data: dict) -> dict:
    url = f"https://graph.facebook.com/{settings.GRAPH_API_VERSION}/{path}"
    body = urllib.parse.urlencode(data).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=body, method="POST"), timeout=30) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read().decode()).get("error", {}).get("message", str(e))
        except Exception:
            msg = str(e)
        raise PublishError(msg)
    except urllib.error.URLError as e:
        raise PublishError(f"Could not reach Meta: {e.reason}")


def image_url(product: dict) -> str:
    if not product["photo_urls"]:
        raise PublishError("Add a product photo first")
    first = product["photo_urls"][0]
    return first if first.startswith("http") else settings.PUBLIC_BASE_URL + first


def publish_instagram(integ: dict | None, product: dict, caption: str) -> str:
    if not integ or not integ["connected"] or not integ["access_token"] or not integ["account_id"]:
        raise PublishError("Connect Instagram in Settings")
    created = _graph(f"{integ['account_id']}/media",
                     {"image_url": image_url(product), "caption": caption, "access_token": integ["access_token"]})
    published = _graph(f"{integ['account_id']}/media_publish",
                       {"creation_id": created["id"], "access_token": integ["access_token"]})
    return published.get("id", "")


def publish_whatsapp_catalog(integ: dict | None, product: dict, seller: dict) -> str:
    if not integ or not integ["connected"] or not integ["access_token"] or not integ["catalog_id"]:
        raise PublishError("Connect your WhatsApp catalogue in Settings")
    item = {
        "id": product["code"],
        "title": product["name"],
        "description": product["description"] or product["name"],
        "availability": "in stock",
        "condition": "new",
        "price": f"{float(product['selling_price']):.2f} INR",
        "link": f"{settings.PUBLIC_BASE_URL}/#/shop/{seller['shop_slug']}",
        "image_link": image_url(product),
        "brand": seller["business_name"],
    }
    res = _graph(f"{integ['catalog_id']}/items_batch", {
        "item_type": "PRODUCT_ITEM",
        "allow_upsert": "true",
        "requests": json.dumps([{"method": "UPDATE", "data": item}]),
        "access_token": integ["access_token"],
    })
    handles = res.get("handles") or []
    return handles[0] if handles else product["code"]
