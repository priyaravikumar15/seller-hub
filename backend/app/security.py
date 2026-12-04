import hashlib
import hmac
import os
import time

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import settings
from .db import get_db, row

ITERATIONS = 200_000
bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, ITERATIONS)
    return f"pbkdf2${ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, iterations, salt, digest = stored.split("$")
    except ValueError:
        return False
    check = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iterations))
    return hmac.compare_digest(check.hex(), digest)


def make_token(user: dict) -> str:
    payload = {"sub": str(user["id"]), "sid": user["seller_id"], "role": user["role"],
               "exp": int(time.time()) + settings.TOKEN_DAYS * 86400}
    return jwt.encode(payload, settings.JWT_SECRET, algorithm="HS256")


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(bearer), db=Depends(get_db)) -> dict:
    if not cred:
        raise HTTPException(401, "Please log in")
    try:
        data = jwt.decode(cred.credentials, settings.JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Your session has expired. Please log in again.")
    user = row(db, "SELECT id, seller_id, name, email, role FROM users WHERE id = %s", (int(data["sub"]),))
    if not user:
        raise HTTPException(401, "Account not found")
    return user


def owner_only(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "owner":
        raise HTTPException(403, "Only the owner can do this")
    return user
