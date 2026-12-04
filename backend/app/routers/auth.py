import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..db import get_db, row, rows
from ..security import current_user, hash_password, make_token, owner_only, verify_password

router = APIRouter(prefix="/api", tags=["auth"])


class RegisterIn(BaseModel):
    business_name: str = Field(min_length=2)
    shop_slug: str = Field(min_length=3, max_length=40)
    order_prefix: str = Field(default="OR", min_length=1, max_length=4)
    name: str = Field(min_length=2)
    email: str
    password: str = Field(min_length=6)
    whatsapp_number: str = ""


class LoginIn(BaseModel):
    email: str
    password: str


class StaffIn(BaseModel):
    name: str = Field(min_length=2)
    email: str
    password: str = Field(min_length=6)


def _clean_email(e: str) -> str:
    e = e.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", e):
        raise HTTPException(400, "Enter a valid email address")
    return e


def _me(db, user):
    seller = row(db, "SELECT id, business_name, shop_slug, order_prefix, logo_url, whatsapp_number, instagram_handle, "
                     "upi_id, address, hashtags, bill_footer, demo_integrations FROM sellers WHERE id = %s", (user["seller_id"],))
    return {"user": user, "seller": seller}


@router.post("/auth/register")
def register(body: RegisterIn, db=Depends(get_db)):
    email = _clean_email(body.email)
    slug = re.sub(r"[^a-z0-9-]", "", body.shop_slug.lower().replace(" ", "-"))
    if len(slug) < 3:
        raise HTTPException(400, "Shop link must have at least 3 letters or numbers")
    if row(db, "SELECT 1 FROM users WHERE email = %s", (email,)):
        raise HTTPException(400, "An account with this email already exists")
    if row(db, "SELECT 1 FROM sellers WHERE shop_slug = %s", (slug,)):
        raise HTTPException(400, "This shop link is taken. Try another.")
    phone = re.sub(r"\D", "", body.whatsapp_number)[-10:]
    seller = row(db, "INSERT INTO sellers (business_name, shop_slug, order_prefix, whatsapp_number) VALUES (%s, %s, %s, %s) "
                     "RETURNING id", (body.business_name.strip(), slug, body.order_prefix.strip().upper(), phone))
    sid = seller["id"]
    db.execute("INSERT INTO locations (seller_id, name, type) VALUES (%s, 'Online stock', 'online'), (%s, 'Store / stall stock', 'store')",
               (sid, sid))
    db.execute("INSERT INTO integrations (seller_id, kind) VALUES (%s, 'instagram'), (%s, 'whatsapp')", (sid, sid))
    user = row(db, "INSERT INTO users (seller_id, name, email, password_hash, role) VALUES (%s, %s, %s, %s, 'owner') "
                   "RETURNING id, seller_id, name, email, role", (sid, body.name.strip(), email, hash_password(body.password)))
    return {"token": make_token(user), **_me(db, user)}


@router.post("/auth/login")
def login(body: LoginIn, db=Depends(get_db)):
    u = row(db, "SELECT * FROM users WHERE email = %s", (body.email.strip().lower(),))
    if not u or not verify_password(body.password, u["password_hash"]):
        raise HTTPException(401, "Email or password is incorrect")
    user = {k: u[k] for k in ("id", "seller_id", "name", "email", "role")}
    return {"token": make_token(user), **_me(db, user)}


@router.get("/auth/me")
def me(user=Depends(current_user), db=Depends(get_db)):
    return _me(db, user)


@router.get("/staff")
def list_staff(user=Depends(owner_only), db=Depends(get_db)):
    return rows(db, "SELECT id, name, email, role, created_at FROM users WHERE seller_id = %s ORDER BY id", (user["seller_id"],))


@router.post("/staff")
def add_staff(body: StaffIn, user=Depends(owner_only), db=Depends(get_db)):
    email = _clean_email(body.email)
    if row(db, "SELECT 1 FROM users WHERE email = %s", (email,)):
        raise HTTPException(400, "An account with this email already exists")
    return row(db, "INSERT INTO users (seller_id, name, email, password_hash, role) VALUES (%s, %s, %s, %s, 'staff') "
                   "RETURNING id, name, email, role, created_at",
               (user["seller_id"], body.name.strip(), email, hash_password(body.password)))


@router.delete("/staff/{staff_id}")
def remove_staff(staff_id: int, user=Depends(owner_only), db=Depends(get_db)):
    r = row(db, "DELETE FROM users WHERE id = %s AND seller_id = %s AND role = 'staff' RETURNING id", (staff_id, user["seller_id"]))
    if not r:
        raise HTTPException(404, "Staff member not found")
    return {"ok": True}
