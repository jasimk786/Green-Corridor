from typing import Optional
from collections import defaultdict
import time
import os

_login_attempts = defaultdict(list)

def _check_rate_limit(ip: str, max_requests: int = 15, window_sec: int = 60) -> bool:
    now = time.time()
    recent = [t for t in _login_attempts[ip] if now - t < window_sec]
    if len(recent) >= max_requests:
        return False
    recent.append(now)
    _login_attempts[ip] = recent
    return True

from fastapi import APIRouter, HTTPException, status, Response, Request
from app.auth.auth_service import signup_driver, login, get_current_user
from app.models.schemas import DriverSignup, LoginSchema
from app.utils.security import decode_jwt_token, hash_password
from app.database.mongodb import db
from pydantic import BaseModel
from bson import ObjectId

router = APIRouter(prefix="/api/auth")
legacy_router = APIRouter(prefix="/auth")


@router.post("/signup-driver")
@legacy_router.post("/signup-driver")
async def signup_driver_endpoint(payload: DriverSignup):
    try:
        res = await signup_driver(payload)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return {"message": "Driver registered. Waiting for approval", "id": res["id"]}


@router.post("/login")
@legacy_router.post("/login")
async def login_endpoint(payload: LoginSchema, response: Response, request: Request):
    client_ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (request.client.host if request.client else "127.0.0.1")
    if not _check_rate_limit(client_ip, max_requests=15, window_sec=60):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many login attempts. Please wait 1 minute before retrying.")

    res = await login(payload.dict())
    if res is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    if isinstance(res, dict) and res.get("status") == "ACCOUNT_NOT_ACTIVE":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=res.get("message", "Account not active"))
    
    # Auto-detect HTTPS for secure cookie flag in production while supporting localhost
    is_secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https" or os.getenv("COOKIE_SECURE", "false").lower() == "true"
    response.set_cookie(key="token", value=res["token"], httponly=True, secure=is_secure, samesite="lax", max_age=86400)
    return res


@router.get("/me")
@legacy_router.get("/me")
async def current_user_endpoint(request: Request):
    user_id = getattr(request.state, "user_id", None)

    if not user_id:
        token = None
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header[7:]
        elif "token" in request.cookies:
            token = request.cookies["token"]

        if not token:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

        payload = decode_jwt_token(token)
        if not payload:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")

        user_id = payload.get("user_id")
        if not user_id:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    user = await get_current_user(str(user_id))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user


@router.post("/logout")
@legacy_router.post("/logout")
async def logout_endpoint(response: Response, request: Request):
    is_secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https" or os.getenv("COOKIE_SECURE", "false").lower() == "true"
    response.delete_cookie(key="token", httponly=True, secure=is_secure, samesite="lax")
    return {"message": "Logged out successfully"}

class ChangePasswordSchema(BaseModel):
    newPassword: str
    currentPassword: Optional[str] = None

@router.post("/change-password")
@legacy_router.post("/change-password")
async def change_password_endpoint(payload: ChangePasswordSchema, request: Request):
    user_id = getattr(request.state, "user_id", None)
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    
    if len(payload.newPassword) < 6:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 6 characters long")
        
    hashed = hash_password(payload.newPassword)
    
    # Update in users collection
    await db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"password_hash": hashed}, "$unset": {"mustChangePassword": ""}})
    
    # Check if driver and update
    driver = await db.drivers.find_one({"_id": ObjectId(user_id)})
    if driver:
        await db.drivers.update_one({"_id": ObjectId(user_id)}, {"$set": {"password_hash": hashed}, "$unset": {"mustChangePassword": ""}})
        
    return {"message": "Password changed successfully"}
