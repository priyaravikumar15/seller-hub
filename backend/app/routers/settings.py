import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..db import get_db, row, rows
from ..security import current_user, owner_only

router = APIRouter(prefix="/api", tags=["settings"])


class SettingsIn(BaseModel):
    business_name: str
    whatsapp_number: str = ""
    instagram_handle: str = ""
    upi_id: str = ""
    address: str = ""
    hashtags: str = ""
    bill_footer: str = ""
    logo_url: str | None = None
    demo_integrations: bool = True


class IntegrationIn(BaseModel):
    account_id: str = ""
    catalog_id: str = ""
    access_token: str = ""
    connected: bool = False


class LocationIn(BaseModel):
    name: str
    type: str = "warehouse"


@router.get("/settings")
def get_settings(user=Depends(current_user), db=Depends(get_db)):
    return row(db, "SELECT * FROM sellers WHERE id = %s", (user["seller_id"],))


@router.put("/settings")
def save_settings(body: SettingsIn, user=Depends(owner_only), db=Depends(get_db)):
    if len(body.business_name.strip()) < 2:
        raise HTTPException(400, "Business name is required")
    return row(db, """UPDATE sellers SET business_name = %s, whatsapp_number = %s, instagram_handle = %s, upi_id = %s,
                      address = %s, hashtags = %s, bill_footer = %s, logo_url = COALESCE(%s, logo_url), demo_integrations = %s
                      WHERE id = %s RETURNING *""",
               (body.business_name.strip(), re.sub(r"\D", "", body.whatsapp_number)[-10:], body.instagram_handle.strip().lstrip("@"),
                body.upi_id.strip(), body.address.strip(), body.hashtags.strip(), body.bill_footer.strip(), body.logo_url,
                body.demo_integrations, user["seller_id"]))


@router.get("/integrations")
def get_integrations(user=Depends(owner_only), db=Depends(get_db)):
    data = rows(db, "SELECT kind, account_id, catalog_id, connected, (access_token IS NOT NULL AND access_token <> '') AS has_token "
                    "FROM integrations WHERE seller_id = %s ORDER BY kind", (user["seller_id"],))
    return data


@router.put("/integrations/{kind}")
def save_integration(kind: str, body: IntegrationIn, user=Depends(owner_only), db=Depends(get_db)):
    if kind not in ("instagram", "whatsapp"):
        raise HTTPException(404, "Unknown integration")
    token = body.access_token.strip() or None
    db.execute("""INSERT INTO integrations (seller_id, kind, account_id, catalog_id, access_token, connected)
                  VALUES (%s, %s, %s, %s, %s, %s)
                  ON CONFLICT (seller_id, kind) DO UPDATE SET account_id = EXCLUDED.account_id, catalog_id = EXCLUDED.catalog_id,
                  access_token = COALESCE(EXCLUDED.access_token, integrations.access_token), connected = EXCLUDED.connected""",
               (user["seller_id"], kind, body.account_id.strip(), body.catalog_id.strip(), token, body.connected))
    return {"ok": True}


@router.get("/locations")
def list_locations(user=Depends(current_user), db=Depends(get_db)):
    return rows(db, "SELECT * FROM locations WHERE seller_id = %s ORDER BY id", (user["seller_id"],))


@router.post("/locations")
def add_location(body: LocationIn, user=Depends(owner_only), db=Depends(get_db)):
    if body.type not in ("store", "warehouse"):
        raise HTTPException(400, "Type must be store or warehouse")
    if not body.name.strip():
        raise HTTPException(400, "Name is required")
    return row(db, "INSERT INTO locations (seller_id, name, type) VALUES (%s, %s, %s) RETURNING *",
               (user["seller_id"], body.name.strip(), body.type))
