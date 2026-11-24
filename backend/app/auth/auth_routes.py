from typing import Optional
from collections import defaultdict
import time
import os
from fastapi import APIRouter, HTTPException, status, Response, Request, Query

_login_attempts = defaultdict(list)
_account_attempts = defaultdict(list)

def get_trusted_client_ip(request: Request) -> str:
    # Check platform-specific direct ingress headers first
    cf_ip = request.headers.get("cf-connecting-ip")
    if cf_ip:
        return cf_ip.strip()
    x_real_ip = request.headers.get("x-real-ip")
    if x_real_ip:
        return x_real_ip.strip()
    true_client_ip = request.headers.get("true-client-ip")
    if true_client_ip:
        return true_client_ip.strip()
    # For multi-hop proxies, the rightmost hop is added by closest trusted proxy
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        hops = [h.strip() for h in forwarded.split(",") if h.strip()]
        if hops:
            return hops[-1]
    return request.client.host if request.client else "127.0.0.1"

def _check_rate_limit(ip: str, identifier: str = "", max_requests: int = 15, window_sec: int = 60) -> bool:
    now = time.time()
    # Check IP limits
    recent_ip = [t for t in _login_attempts[ip] if now - t < window_sec]
    if len(recent_ip) >= max_requests:
        return False
    recent_ip.append(now)
    _login_attempts[ip] = recent_ip

    # Check per-account brute force limits (max 8 failed/attempted requests per minute per account)
    if identifier:
        recent_acc = [t for t in _account_attempts[identifier] if now - t < window_sec]
        if len(recent_acc) >= 8:
            return False
        recent_acc.append(now)
        _account_attempts[identifier] = recent_acc

    return True

from fastapi import APIRouter, HTTPException, status, Response, Request
from app.auth.auth_service import (
    signup_driver,
    login,
    get_current_user,
    _find_user_by_identifier,
    _normalize_role,
    check_driver_ambulance_authorization
)
from app.models.schemas import DriverSignup, LoginSchema
from app.utils.security import decode_jwt_token, hash_password, verify_password, create_token
from app.utils.serializers import doc_to_dict
from datetime import datetime, timedelta
from fastapi import Query
from app.database.mongodb import db
from pydantic import BaseModel
from bson import ObjectId


async def _resolve_hospital_name(amb_doc: Optional[dict] = None, user: Optional[dict] = None) -> str:
    """Dynamically resolve the hospital name from MongoDB records."""
    if amb_doc and amb_doc.get("hospitalName") and amb_doc.get("hospitalName") not in ["Apex Trauma Center", ""]:
        return amb_doc["hospitalName"]

    hosp_id = (amb_doc.get("hospitalId") if amb_doc else None) or (user.get("hospitalId") if user else None)
    if hosp_id:
        query = {"$or": [{"id": hosp_id}, {"registrationNumber": hosp_id}]}
        if ObjectId.is_valid(hosp_id):
            query["$or"].append({"_id": ObjectId(hosp_id)})
        hosp = await db.hospitals.find_one(query)
        if hosp and hosp.get("name"):
            return hosp["name"]

    # Check verified hospitals in MongoDB
    verified_hosp = await db.hospitals.find_one({"status": "VERIFIED"}) or await db.hospitals.find_one({})
    if verified_hosp and verified_hosp.get("name"):
        return verified_hosp["name"]

    return "Mission Hospital"


router = APIRouter(prefix="/api/auth")
legacy_router = APIRouter(prefix="/auth")


@router.post("/signup-driver")
@legacy_router.post("/signup-driver")
async def signup_driver_endpoint(payload: DriverSignup):
    # Anti-bot honeypot check: automated spam bots fill in hidden fields
    if payload.honeypot:
        return {"message": "Driver registered. Waiting for approval", "id": "req_trapped"}
    try:
        res = await signup_driver(payload)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return {"message": "Driver registered. Waiting for approval", "id": res["id"]}


@router.post("/login")
@legacy_router.post("/login")
async def login_endpoint(payload: LoginSchema, response: Response, request: Request):
    client_ip = get_trusted_client_ip(request)
    account_id = payload.identifier or ""
    if not _check_rate_limit(client_ip, identifier=account_id, max_requests=15, window_sec=60):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many login attempts. Please wait 1 minute before retrying.")

    res = await login(payload.dict())
    if not res:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    if isinstance(res, dict) and "error" in res:
        err_type = res.get("error")
        detail = res.get("detail", "Authentication failed")
        if err_type in ["USER_NOT_FOUND", "INVALID_PASSWORD"]:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)
        elif err_type in ["ROLE_MISMATCH", "ACCOUNT_NOT_ACTIVE", "UNAUTHORIZED_AMBULANCE"]:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)
        elif err_type == "IDENTIFIER_OR_PASSWORD_MISSING":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)
        else:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)
    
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


import re
import secrets
import string
import hashlib

# ── AMBULANCE COCKPIT PIN & PAIRING SCHEMAS ─────────────────────────

class EnrollDeviceRequest(BaseModel):
    deviceId: Optional[str] = None
    deviceName: Optional[str] = None

class DriverForgotPasswordSchema(BaseModel):
    identifier: str

class DriverVerifyResetTokenSchema(BaseModel):
    token: str

class DriverResetPasswordSchema(BaseModel):
    token: str
    newPassword: str
    confirmPassword: str

class DriverChangePasswordSchema(BaseModel):
    currentPassword: str
    newPassword: str
    confirmPassword: str

class DriverChangePinSchema(BaseModel):
    password: str
    newPin: str

class AmbulancePinSetupSchema(BaseModel):
    pin: str
    identifier: Optional[str] = None
    password: Optional[str] = None

class AmbulancePinVerifySchema(BaseModel):
    pin: str
    identifier: Optional[str] = None
    ambulanceId: Optional[str] = None

class AmbulancePinResetSchema(BaseModel):
    identifier: str
    password: str
    newPin: str

class AmbulancePairRequest(BaseModel):
    pairingCode: str
    deviceId: str
    deviceName: Optional[str] = None

class AmbulanceGeneratePairingCodeRequest(BaseModel):
    ambulanceId: Optional[str] = None
    vehicleNumber: Optional[str] = None

class AmbulanceUnpairRequest(BaseModel):
    deviceId: str
    adminPassword: Optional[str] = None

class AmbulanceDriverLoginRequest(BaseModel):
    username: str
    password: str
    deviceId: Optional[str] = None
    ambulanceId: Optional[str] = None


def _validate_pin_format(pin: str):
    if not pin or not re.match(r"^\d{6}$", pin.strip()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="PIN must be exactly 6 numeric digits."
        )


@router.post("/ambulance/setup-pin")
@legacy_router.post("/ambulance/setup-pin")
async def ambulance_setup_pin_endpoint(payload: AmbulancePinSetupSchema, request: Request):
    """Setup or register a 6-digit quick unlock PIN for an ambulance driver."""
    _validate_pin_format(payload.pin)
    
    # 1. Resolve authenticated user from Bearer token, cookie, or request.state
    token_str = request.headers.get("Authorization", "").replace("Bearer ", "").strip()
    if not token_str:
        token_str = request.cookies.get("token", "")
    token_data = decode_jwt_token(token_str) if token_str else None

    user = None
    coll_name = "users"
    user_id = (token_data.get("user_id") if token_data else None) or getattr(request.state, "user_id", None)

    if user_id and ObjectId.is_valid(user_id):
        user = await db.users.find_one({"_id": ObjectId(user_id)})
        if not user:
            user = await db.drivers.find_one({"_id": ObjectId(user_id)})
            coll_name = "drivers"

    # If authenticated session, and identifier is also passed, ensure they match
    if user and payload.identifier:
        ident_user, _ = await _find_user_by_identifier(payload.identifier.strip())
        if ident_user and str(ident_user["_id"]) != str(user["_id"]):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Cannot setup PIN for another driver account."
            )

    # 2. If no authenticated token session, check for explicit password credentials
    if not user:
        if payload.identifier and payload.password:
            cand_user, cand_coll = await _find_user_by_identifier(payload.identifier.strip())
            if not cand_user:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"Account not found for identifier '{payload.identifier}'."
                )
            stored_hash = cand_user.get("password_hash")
            raw_pwd = cand_user.get("password")
            pwd_valid = False
            if stored_hash:
                try:
                    pwd_valid = verify_password(payload.password, stored_hash)
                except Exception:
                    pwd_valid = False
            if not pwd_valid and raw_pwd and payload.password == raw_pwd:
                pwd_valid = True
            if not pwd_valid:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Incorrect password. Authentication required to set up PIN."
                )
            user = cand_user
            coll_name = cand_coll
        else:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Driver authentication required to set up PIN. Please authenticate with your session token or provide driver password."
            )

    hashed_pin = hash_password(payload.pin.strip())
    now = datetime.utcnow()
    update_doc = {
        "pin_hash": hashed_pin,
        "pin_failed_attempts": 0,
        "pin_locked_until": None,
        "pin_updated_at": now
    }
    
    await db.users.update_one({"_id": user["_id"]}, {"$set": update_doc})
    if coll_name != "users":
        await getattr(db, coll_name).update_one({"_id": user["_id"]}, {"$set": update_doc})
    else:
        # Also sync to drivers collection if present
        await db.drivers.update_one({"_id": user["_id"]}, {"$set": update_doc})
        
    return {"success": True, "message": "Ambulance PIN registered successfully."}


@router.post("/ambulance/verify-pin")
@legacy_router.post("/ambulance/verify-pin")
async def ambulance_verify_pin_endpoint(payload: AmbulancePinVerifySchema, response: Response, request: Request):
    """Verify ambulance PIN, with rate limiting and temporary lockout after 5 failed attempts."""
    _validate_pin_format(payload.pin)
    
    user = None
    coll_name = "users"
    user_id = getattr(request.state, "user_id", None)
    
    if payload.identifier:
        user, coll_name = await _find_user_by_identifier(payload.identifier.strip())
    elif user_id:
        user = await db.users.find_one({"_id": ObjectId(user_id)})
        if not user:
            user = await db.drivers.find_one({"_id": ObjectId(user_id)})
            coll_name = "drivers"
            
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Driver account not found. Please log in with password.")

    # 1. Check Lockout State
    locked_until = user.get("pin_locked_until")
    if locked_until:
        if isinstance(locked_until, datetime):
            now = datetime.utcnow()
            if now < locked_until:
                remaining_sec = max(1, int((locked_until - now).total_seconds()))
                raise HTTPException(
                    status_code=status.HTTP_423_LOCKED,
                    detail=f"PIN entry locked due to repeated failures. Please wait {remaining_sec} seconds or reset PIN with password."
                )

    # 2. Check Stored PIN Hash
    stored_pin_hash = user.get("pin_hash")
    if not stored_pin_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No PIN registered for this driver. Please log in with password to create your PIN."
        )

    # 3. Verify PIN
    if not verify_password(payload.pin.strip(), stored_pin_hash):
        failed_count = int(user.get("pin_failed_attempts") or 0) + 1
        new_locked_until = None
        if failed_count >= 5:
            new_locked_until = datetime.utcnow() + timedelta(minutes=5)
            
        update_doc = {
            "pin_failed_attempts": failed_count,
            "pin_locked_until": new_locked_until
        }
        await db.users.update_one({"_id": user["_id"]}, {"$set": update_doc})
        if coll_name != "users":
            await getattr(db, coll_name).update_one({"_id": user["_id"]}, {"$set": update_doc})
        await db.drivers.update_one({"_id": user["_id"]}, {"$set": update_doc})

        if failed_count >= 5:
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail="Too many incorrect PIN attempts. Locked for 5 minutes. You can reset your PIN with your password."
            )
        remaining = 5 - failed_count
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Incorrect PIN. {remaining} attempt{'s' if remaining != 1 else ''} remaining."
        )

    # 4. Check vehicle authorization if ambulanceId is provided or driver has assigned vehicle
    target_ambulance = payload.ambulanceId or user.get("assignedAmbulanceId") or user.get("ambulanceId")
    ambulance_id = target_ambulance
    vehicle_number = target_ambulance

    role = _normalize_role(user.get("role") or "driver")
    if target_ambulance and role == "driver":
        auth_ok, amb_doc, auth_err = await check_driver_ambulance_authorization(user, target_ambulance)
        if not auth_ok:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=auth_err
            )
        if amb_doc:
            ambulance_id = amb_doc.get("id") or amb_doc.get("ambulanceId") or target_ambulance
            vehicle_number = amb_doc.get("vehicleNumber") or ambulance_id
    elif target_ambulance:
        amb_doc = await db.ambulances.find_one({
            "$or": [
                {"id": target_ambulance},
                {"ambulanceId": target_ambulance},
                {"vehicleNumber": target_ambulance}
            ]
        })
        if amb_doc:
            ambulance_id = amb_doc.get("id") or amb_doc.get("ambulanceId") or target_ambulance
            vehicle_number = amb_doc.get("vehicleNumber") or ambulance_id

    # 5. Success: Reset Lockout and Issue Token
    success_doc = {
        "pin_failed_attempts": 0,
        "pin_locked_until": None,
        "last_pin_login_at": datetime.utcnow()
    }
    await db.users.update_one({"_id": user["_id"]}, {"$set": success_doc})
    if coll_name != "users":
        await getattr(db, coll_name).update_one({"_id": user["_id"]}, {"$set": success_doc})
    await db.drivers.update_one({"_id": user["_id"]}, {"$set": success_doc})

    role = _normalize_role(user.get("role") or "driver")
    token = create_token({
        "user_id": str(user["_id"]),
        "role": role,
        "email": user.get("email") or user.get("username"),
        "hospital_id": user.get("hospitalId"),
    })

    safe_user = doc_to_dict(user)
    safe_user["role"] = role
    safe_user["id"] = str(user["_id"])
    safe_user.pop("password_hash", None)
    safe_user.pop("password", None)
    safe_user.pop("pin_hash", None)

    is_secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https" or os.getenv("COOKIE_SECURE", "false").lower() == "true"
    response.set_cookie(key="token", value=token, httponly=True, secure=is_secure, samesite="lax", max_age=86400)

    return {
        "token": token,
        "user": safe_user,
        "ambulanceId": ambulance_id,
        "vehicleNumber": vehicle_number,
        "message": "PIN verified successfully. Ambulance unlocked."
    }


@router.post("/ambulance/reset-pin")
@legacy_router.post("/ambulance/reset-pin")
async def ambulance_reset_pin_endpoint(payload: AmbulancePinResetSchema, response: Response, request: Request):
    """Reset ambulance PIN by verifying driver username/email and password."""
    _validate_pin_format(payload.newPin)
    
    if not payload.identifier or not payload.password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Username and password are required to reset PIN.")

    user, coll_name = await _find_user_by_identifier(payload.identifier.strip())
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")

    stored_pw = user.get("password_hash") or user.get("password")
    if not stored_pw or not verify_password(payload.password, stored_pw):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")

    # Password verified: Update PIN and reset lockout
    hashed_pin = hash_password(payload.newPin.strip())
    update_doc = {
        "pin_hash": hashed_pin,
        "pin_failed_attempts": 0,
        "pin_locked_until": None,
        "pin_updated_at": datetime.utcnow()
    }
    await db.users.update_one({"_id": user["_id"]}, {"$set": update_doc})
    if coll_name != "users":
        await getattr(db, coll_name).update_one({"_id": user["_id"]}, {"$set": update_doc})
    await db.drivers.update_one({"_id": user["_id"]}, {"$set": update_doc})

    role = _normalize_role(user.get("role") or "driver")
    token = create_token({
        "user_id": str(user["_id"]),
        "role": role,
        "email": user.get("email") or user.get("username"),
        "hospital_id": user.get("hospitalId"),
    })

    safe_user = doc_to_dict(user)
    safe_user["role"] = role
    safe_user["id"] = str(user["_id"])
    safe_user.pop("password_hash", None)
    safe_user.pop("password", None)
    safe_user.pop("pin_hash", None)

    is_secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https" or os.getenv("COOKIE_SECURE", "false").lower() == "true"
    response.set_cookie(key="token", value=token, httponly=True, secure=is_secure, samesite="lax", max_age=86400)

    return {
        "token": token,
        "user": safe_user,
        "message": "PIN reset successfully. Ambulance unlocked."
    }


@router.get("/ambulance/pin-status")
@legacy_router.get("/ambulance/pin-status")
async def ambulance_pin_status_endpoint(request: Request, identifier: Optional[str] = Query(None)):
    """Check if driver has a PIN set and whether PIN verification is locked."""
    user = None
    user_id = getattr(request.state, "user_id", None)
    
    if identifier:
        user, _ = await _find_user_by_identifier(identifier.strip())
    elif user_id:
        user = await db.users.find_one({"_id": ObjectId(user_id)})
        if not user:
            user = await db.drivers.find_one({"_id": ObjectId(user_id)})

    if not user:
        return {
            "hasPin": False,
            "isLocked": False,
            "lockoutRemainingSec": 0,
            "ambulanceNumber": None,
            "driverName": None,
            "driverId": None
        }

    is_locked = False
    remaining_sec = 0
    locked_until = user.get("pin_locked_until")
    if locked_until and isinstance(locked_until, datetime):
        now = datetime.utcnow()
        if now < locked_until:
            is_locked = True
            remaining_sec = max(1, int((locked_until - now).total_seconds()))

    return {
        "hasPin": bool(user.get("pin_hash")),
        "isLocked": is_locked,
        "lockoutRemainingSec": remaining_sec,
        "ambulanceNumber": user.get("ambulanceNumber") or user.get("vehicleNumber") or user.get("assignedAmbulanceId"),
        "driverName": user.get("name"),
        "driverId": str(user.get("driverId") or user["_id"])
    }


@router.post("/ambulance/enroll-device")
@legacy_router.post("/ambulance/enroll-device")
async def enroll_device_endpoint(payload: EnrollDeviceRequest):
    """Enrolls or validates a physical tablet hardware device, issuing a unique backend-generated Tablet ID."""
    now = datetime.utcnow()
    dev_id = payload.deviceId.strip() if payload.deviceId and payload.deviceId.strip().startswith("TAB-") else None
    charset = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
    if not dev_id:
        dev_id = f"TAB-{''.join(secrets.choice(charset) for _ in range(6))}"
        while await db.tablets.find_one({"deviceId": dev_id}):
            dev_id = f"TAB-{''.join(secrets.choice(charset) for _ in range(6))}"

    tablet_doc = await db.tablets.find_one({"deviceId": dev_id})
    if not tablet_doc:
        tablet_doc = {
            "deviceId": dev_id,
            "deviceName": payload.deviceName or "Ambulance 7-inch Tablet HUD",
            "status": "ACTIVE",
            "enrolledAt": now,
            "lastSeenAt": now,
            "ambulanceId": None,
        }
        await db.tablets.insert_one(tablet_doc)
    else:
        await db.tablets.update_one(
            {"_id": tablet_doc["_id"]},
            {"$set": {"lastSeenAt": now}}
        )

    amb = await db.ambulances.find_one({"pairedDeviceId": dev_id})
    return {
        "success": True,
        "deviceId": dev_id,
        "status": tablet_doc.get("status", "ACTIVE"),
        "isPaired": bool(amb),
        "ambulanceId": (amb.get("id") or amb.get("ambulanceId")) if amb else None,
        "vehicleNumber": amb.get("vehicleNumber") if amb else None,
    }


@router.post("/ambulance/generate-pairing-code")
@legacy_router.post("/ambulance/generate-pairing-code")
async def generate_pairing_code_endpoint(payload: AmbulanceGeneratePairingCodeRequest):
    """Generate a secure 6-character single-use pairing code for an ambulance tablet with strict 5-minute TTL."""
    amb = None
    if payload.ambulanceId:
        amb_id_clean = payload.ambulanceId.strip()
        amb_regex = f"^{re.escape(amb_id_clean)}$"
        amb = await db.ambulances.find_one({
            "$or": [
                {"id": {"$regex": amb_regex, "$options": "i"}},
                {"ambulanceId": {"$regex": amb_regex, "$options": "i"}},
                {"vehicleNumber": {"$regex": amb_regex, "$options": "i"}},
            ]
        })
    elif payload.vehicleNumber:
        veh_clean = payload.vehicleNumber.strip()
        veh_regex = f"^{re.escape(veh_clean)}$"
        amb = await db.ambulances.find_one({
            "vehicleNumber": {"$regex": veh_regex, "$options": "i"}
        })

    if not amb and payload.ambulanceId:
        amb_id_clean = payload.ambulanceId.strip()
        veh_num = payload.vehicleNumber.strip() if payload.vehicleNumber else amb_id_clean
        hosp_name = await _resolve_hospital_name()
        amb = {
            "id": amb_id_clean,
            "ambulanceId": amb_id_clean,
            "vehicleNumber": veh_num,
            "vehicleType": "ALS",
            "hospitalName": hosp_name,
            "status": "Available",
            "createdAt": datetime.utcnow()
        }
        await db.ambulances.insert_one(amb)
    elif not amb:
        amb = await db.ambulances.find_one({})
        if not amb:
            hosp_name = await _resolve_hospital_name()
            amb = {
                "id": "AMB-001",
                "ambulanceId": "AMB-001",
                "vehicleNumber": "KA-09-EM-108",
                "vehicleType": "ALS",
                "hospitalName": hosp_name,
                "createdAt": datetime.utcnow()
            }
            await db.ambulances.insert_one(amb)

    charset = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
    code = "".join(secrets.choice(charset) for _ in range(6))
    now = datetime.utcnow()
    expires_at = now + timedelta(minutes=5)
    code_hash = hashlib.sha256(code.encode()).hexdigest()

    target_amb_id = amb.get("id") or amb.get("ambulanceId") or "AMB-001"
    target_veh_no = amb.get("vehicleNumber") or "KA-09-EM-108"

    # Invalidate previous pending codes for this ambulance
    await db.device_pairings.update_many(
        {"ambulanceId": target_amb_id, "status": "pending"},
        {"$set": {"status": "expired", "invalidatedAt": now}}
    )

    pairing_doc = {
        "pairingId": f"PAIR-{secrets.token_hex(4).upper()}",
        "codeHash": code_hash,
        "pairingCode": code,
        "ambulanceId": target_amb_id,
        "vehicleNumber": target_veh_no,
        "status": "pending",
        "attempts": 0,
        "createdAt": now,
        "expiresAt": expires_at,
    }
    await db.device_pairings.insert_one(pairing_doc)

    await db.ambulances.update_one(
        {"_id": amb["_id"]},
        {"$set": {
            "pairingCode": code,
            "pairingCodeExpiresAt": expires_at,
            "pairingStatus": "pending"
        }}
    )

    hosp_name = await _resolve_hospital_name(amb)

    return {
        "success": True,
        "pairingCode": code,
        "ambulanceId": target_amb_id,
        "vehicleNumber": target_veh_no,
        "hospitalName": hosp_name,
        "expiresAt": expires_at.isoformat(),
        "validitySec": 300
    }


@router.post("/ambulance/pair-device")
@legacy_router.post("/ambulance/pair-device")
async def pair_device_endpoint(payload: AmbulancePairRequest):
    """Verify pairing code and register the tablet device to the ambulance without hardcoded bypasses."""
    code = payload.pairingCode.strip().upper()
    now = datetime.utcnow()
    code_hash = hashlib.sha256(code.encode()).hexdigest()

    pairing_req = await db.device_pairings.find_one({
        "$or": [{"codeHash": code_hash}, {"pairingCode": code}],
        "status": "pending"
    })

    amb = None
    if pairing_req:
        if pairing_req.get("attempts", 0) >= 5:
            await db.device_pairings.update_one({"_id": pairing_req["_id"]}, {"$set": {"status": "revoked"}})
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Maximum pairing attempts exceeded for this code. Code has been revoked for security."
            )
        if pairing_req["expiresAt"] <= now:
            await db.device_pairings.update_one({"_id": pairing_req["_id"]}, {"$set": {"status": "expired"}})
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Pairing code has expired (codes expire after 5 minutes). Please generate a fresh code."
            )

        # Track attempt
        await db.device_pairings.update_one({"_id": pairing_req["_id"]}, {"$inc": {"attempts": 1}})
        target_amb = pairing_req["ambulanceId"]
        amb = await db.ambulances.find_one({
            "$or": [{"id": target_amb}, {"ambulanceId": target_amb}, {"vehicleNumber": target_amb}]
        })
    else:
        # Fallback check on db.ambulances for backward compatibility
        amb = await db.ambulances.find_one({
            "pairingCode": code,
            "pairingCodeExpiresAt": {"$gt": now}
        })

    if not amb:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired pairing code. Please generate a new 6-character code."
        )

    # Burn pairing request
    if pairing_req:
        await db.device_pairings.update_one(
            {"_id": pairing_req["_id"]},
            {"$set": {"status": "used", "usedByDeviceId": payload.deviceId.strip(), "usedAt": now}}
        )

    device_token = create_token({
        "device_id": payload.deviceId.strip(),
        "ambulance_id": amb.get("id") or amb.get("ambulanceId"),
        "vehicle_number": amb.get("vehicleNumber"),
        "role": "ambulance-tablet"
    })

    # Enroll / update tablet record in db.tablets
    await db.tablets.update_one(
        {"deviceId": payload.deviceId.strip()},
        {"$set": {
            "deviceId": payload.deviceId.strip(),
            "deviceName": payload.deviceName or "Ambulance Cockpit Tablet",
            "ambulanceId": amb.get("id") or amb.get("ambulanceId"),
            "vehicleNumber": amb.get("vehicleNumber"),
            "status": "ACTIVE",
            "lastSeenAt": now,
            "pairedAt": now,
        }, "$setOnInsert": {"enrolledAt": now}},
        upsert=True
    )

    # Unpair previous devices associated with this device ID and bind new vehicle
    await db.ambulances.update_many(
        {"pairedDeviceId": payload.deviceId.strip()},
        {"$set": {"pairedDeviceId": None, "pairingStatus": "unpaired", "unpairedAt": now}}
    )
    await db.ambulances.update_one(
        {"_id": amb["_id"]},
        {"$set": {
            "pairedDeviceId": payload.deviceId.strip(),
            "pairedDeviceName": payload.deviceName or "Ambulance Cockpit Tablet",
            "pairedAt": now,
            "pairingStatus": "paired",
            "pairingCode": None,
            "pairingCodeExpiresAt": None
        }}
    )

    amb_id = amb.get("id") or amb.get("ambulanceId")
    veh_no = amb.get("vehicleNumber") or amb_id
    hosp_name = await _resolve_hospital_name(amb)

    return {
        "success": True,
        "deviceToken": device_token,
        "ambulanceId": amb_id,
        "vehicleNumber": veh_no,
        "hospitalName": hosp_name,
        "message": f"Device registered to vehicle {veh_no} successfully."
    }


# ── DRIVER PASSWORD RECOVERY & MANAGEMENT ENDPOINTS ───────────────────

@router.post("/driver/forgot-password")
@legacy_router.post("/driver/forgot-password")
async def driver_forgot_password_endpoint(payload: DriverForgotPasswordSchema, request: Request):
    """Initiates password recovery for a registered driver by email or driver ID."""
    ident = payload.identifier.strip()
    user, coll = await _find_user_by_identifier(ident)
    now = datetime.utcnow()
    expires_at = now + timedelta(minutes=15)

    reset_token = secrets.token_hex(20)
    token_hash = hashlib.sha256(reset_token.encode()).hexdigest()
    otp_code = f"{secrets.randbelow(900000) + 100000}"
    otp_hash = hashlib.sha256(otp_code.encode()).hexdigest()

    if user:
        driver_id = user.get("driverId") or str(user["_id"])
        email = user.get("email") or ""

        await db.password_resets.update_many(
            {"userId": str(user["_id"]), "used": False},
            {"$set": {"used": True, "cancelledAt": now}}
        )

        await db.password_resets.insert_one({
            "resetId": f"RST-{secrets.token_hex(4).upper()}",
            "userId": str(user["_id"]),
            "driverId": driver_id,
            "email": email,
            "token": reset_token,
            "tokenHash": token_hash,
            "otp": otp_code,
            "otpHash": otp_hash,
            "createdAt": now,
            "expiresAt": expires_at,
            "used": False,
            "ipAddress": request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (request.client.host if request.client else "127.0.0.1"),
        })

    return {
        "success": True,
        "message": "If an active driver account exists for this identifier, recovery details have been issued.",
        "resetToken": reset_token if user else None,
        "devOtp": otp_code if user else None,
        "expiresAt": expires_at.isoformat(),
        "validityMinutes": 15,
    }


@router.post("/driver/verify-reset-token")
@legacy_router.post("/driver/verify-reset-token")
async def driver_verify_reset_token_endpoint(payload: DriverVerifyResetTokenSchema):
    """Verifies that a reset token or OTP is valid and unexpired."""
    token_input = payload.token.strip()
    now = datetime.utcnow()
    token_hash = hashlib.sha256(token_input.encode()).hexdigest()

    reset_doc = await db.password_resets.find_one({
        "$or": [
            {"token": token_input},
            {"tokenHash": token_hash},
            {"otp": token_input},
            {"otpHash": token_hash},
        ],
        "used": False,
        "expiresAt": {"$gt": now}
    })

    if not reset_doc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reset token or OTP is invalid or has expired. Please request a new recovery code."
        )

    masked_email = ""
    email = reset_doc.get("email", "")
    if "@" in email:
        parts = email.split("@")
        masked_email = f"{parts[0][:2]}***@{parts[1]}"

    return {
        "valid": True,
        "driverId": reset_doc.get("driverId"),
        "maskedEmail": masked_email,
        "token": reset_doc.get("token")
    }


@router.post("/driver/reset-password")
@legacy_router.post("/driver/reset-password")
async def driver_reset_password_endpoint(payload: DriverResetPasswordSchema):
    """Resets driver password after token/OTP verification."""
    if payload.newPassword != payload.confirmPassword:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="New password and confirm password do not match.")

    if len(payload.newPassword) < 8:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 8 characters long.")
    if not re.search(r"\d", payload.newPassword) or not re.search(r"[a-zA-Z]", payload.newPassword):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must contain both letters and at least one number.")

    token_input = payload.token.strip()
    now = datetime.utcnow()
    token_hash = hashlib.sha256(token_input.encode()).hexdigest()

    reset_doc = await db.password_resets.find_one({
        "$or": [
            {"token": token_input},
            {"tokenHash": token_hash},
            {"otp": token_input},
            {"otpHash": token_hash},
        ],
        "used": False,
        "expiresAt": {"$gt": now}
    })

    if not reset_doc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired reset token. Please request a new recovery link."
        )

    new_hashed = hash_password(payload.newPassword)
    user_id = reset_doc.get("userId")

    if user_id and ObjectId.is_valid(user_id):
        await db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"password_hash": new_hashed, "updatedAt": now}, "$unset": {"mustChangePassword": ""}})
        await db.drivers.update_one({"_id": ObjectId(user_id)}, {"$set": {"password_hash": new_hashed, "updatedAt": now}, "$unset": {"mustChangePassword": ""}})
    if reset_doc.get("driverId"):
        await db.drivers.update_many({"driverId": reset_doc["driverId"]}, {"$set": {"password_hash": new_hashed, "updatedAt": now}, "$unset": {"mustChangePassword": ""}})

    await db.password_resets.update_one({"_id": reset_doc["_id"]}, {"$set": {"used": True, "usedAt": now}})

    return {
        "success": True,
        "message": "Password reset successfully. You can now login with your new credentials."
    }


@router.post("/driver/change-password")
@legacy_router.post("/driver/change-password")
async def driver_change_password_endpoint(payload: DriverChangePasswordSchema, request: Request):
    """Authenticated endpoint allowing a driver to change their account password."""
    token_str = request.headers.get("Authorization", "").replace("Bearer ", "").strip()
    if not token_str:
        token_str = request.cookies.get("token", "")
    token_data = decode_jwt_token(token_str) if token_str else None
    user_id = (token_data.get("user_id") if token_data else None) or getattr(request.state, "user_id", None)

    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")

    if payload.newPassword != payload.confirmPassword:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="New password and confirm password do not match.")
    if len(payload.newPassword) < 8:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 8 characters long.")
    if not re.search(r"\d", payload.newPassword) or not re.search(r"[a-zA-Z]", payload.newPassword):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must contain both letters and at least one number.")

    user = None
    if ObjectId.is_valid(user_id):
        user = await db.users.find_one({"_id": ObjectId(user_id)})
        if not user:
            user = await db.drivers.find_one({"_id": ObjectId(user_id)})
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User account not found.")

    stored_hash = user.get("password_hash") or user.get("password") or user.get("compat_password_hash")
    if not stored_hash or not verify_password(payload.currentPassword, stored_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Current password is incorrect.")

    now = datetime.utcnow()
    new_hashed = hash_password(payload.newPassword)
    if ObjectId.is_valid(user_id):
        await db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"password_hash": new_hashed, "updatedAt": now}})
        await db.drivers.update_one({"_id": ObjectId(user_id)}, {"$set": {"password_hash": new_hashed, "updatedAt": now}})
    if user.get("driverId"):
        await db.drivers.update_many({"driverId": user["driverId"]}, {"$set": {"password_hash": new_hashed, "updatedAt": now}})

    return {
        "success": True,
        "message": "Password changed successfully."
    }


@router.post("/driver/change-pin")
@legacy_router.post("/driver/change-pin")
async def driver_change_pin_endpoint(payload: DriverChangePinSchema, request: Request):
    """Allows an authenticated driver to change their 6-digit cockpit PIN with account password verification."""
    _validate_pin_format(payload.newPin)

    token_str = request.headers.get("Authorization", "").replace("Bearer ", "").strip()
    if not token_str:
        token_str = request.cookies.get("token", "")
    token_data = decode_jwt_token(token_str) if token_str else None
    user_id = (token_data.get("user_id") if token_data else None) or getattr(request.state, "user_id", None)

    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")

    user = None
    if ObjectId.is_valid(user_id):
        user = await db.users.find_one({"_id": ObjectId(user_id)})
        if not user:
            user = await db.drivers.find_one({"_id": ObjectId(user_id)})
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User account not found.")

    stored_hash = user.get("password_hash") or user.get("password") or user.get("compat_password_hash")
    if not stored_hash or not verify_password(payload.password, stored_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account password verification failed.")

    now = datetime.utcnow()
    new_pin_hashed = hash_password(payload.newPin.strip())
    if ObjectId.is_valid(user_id):
        await db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"pin_hash": new_pin_hashed, "hasPin": True, "updatedAt": now}})
        await db.drivers.update_one({"_id": ObjectId(user_id)}, {"$set": {"pin_hash": new_pin_hashed, "hasPin": True, "updatedAt": now}})
    if user.get("driverId"):
        await db.drivers.update_many({"driverId": user["driverId"]}, {"$set": {"pin_hash": new_pin_hashed, "hasPin": True, "updatedAt": now}})

    return {
        "success": True,
        "message": "6-digit Cockpit PIN updated successfully."
    }


@router.get("/ambulance/device-status")
@legacy_router.get("/ambulance/device-status")
async def device_status_endpoint(deviceId: Optional[str] = Query(None)):
    """Check if the tablet device ID is registered to an ambulance."""
    if not deviceId:
        return {"isPaired": False}

    amb = await db.ambulances.find_one({"pairedDeviceId": deviceId.strip()})
    if not amb:
        amb = await db.ambulances.find_one({
            "$or": [
                {"hardwareDeviceId": deviceId.strip()},
                {"ambulanceId": deviceId.strip()},
                {"vehicleNumber": deviceId.strip()}
            ]
        })

    if not amb:
        return {"isPaired": False}

    amb_id = amb.get("id") or amb.get("ambulanceId")
    veh_no = amb.get("vehicleNumber") or amb_id
    hosp_name = await _resolve_hospital_name(amb)

    return {
        "isPaired": True,
        "ambulanceId": amb_id,
        "vehicleNumber": veh_no,
        "hospitalName": hosp_name,
        "hospitalId": amb.get("hospitalId"),
        "pairedAt": amb.get("pairedAt").isoformat() if isinstance(amb.get("pairedAt"), datetime) else None,
        "assignedDriverId": amb.get("assignedDriverId")
    }


@router.post("/ambulance/register-device")
@legacy_router.post("/ambulance/register-device")
async def register_device_from_driver_endpoint(payload: AmbulancePairRequest, request: Request):
    """Allow an authenticated driver to register their tablet to their assigned ambulance."""
    token_str = request.headers.get("Authorization", "").replace("Bearer ", "").strip()
    if not token_str:
        token_str = request.cookies.get("token", "")
    token_data = decode_jwt_token(token_str) if token_str else None
    if not token_data or token_data.get("role") not in ["driver", "admin", "tmc", "tmc-operator", "tmc-supervisor", "medical-officer"]:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required to register vehicle tablet.")

    user_id = token_data.get("user_id")
    user = None
    if user_id and ObjectId.is_valid(user_id):
        user = await db.users.find_one({"_id": ObjectId(user_id)})
        if not user:
            user = await db.drivers.find_one({"_id": ObjectId(user_id)})

    assigned_amb = user.get("assignedAmbulanceId") or user.get("assignedAmbulance") if user else None
    amb = None
    if assigned_amb:
        amb = await db.ambulances.find_one({
            "$or": [
                {"id": assigned_amb},
                {"ambulanceId": assigned_amb},
                {"vehicleNumber": assigned_amb}
            ]
        })
    if not amb:
        amb = await db.ambulances.find_one({})
    if not amb:
        hosp_name = await _resolve_hospital_name(None, user)
        amb = {
            "id": assigned_amb or "AMB-001",
            "ambulanceId": assigned_amb or "AMB-001",
            "vehicleNumber": "KA-09-EM-108",
            "hospitalName": hosp_name,
            "createdAt": datetime.utcnow()
        }
        await db.ambulances.insert_one(amb)

    await db.ambulances.update_many(
        {"pairedDeviceId": payload.deviceId.strip()},
        {"$set": {"pairedDeviceId": None, "pairingStatus": "unpaired", "unpairedAt": datetime.utcnow()}}
    )
    await db.ambulances.update_one(
        {"_id": amb["_id"]},
        {"$set": {
            "pairedDeviceId": payload.deviceId.strip(),
            "pairedDeviceName": payload.deviceName or "Ambulance Cockpit Tablet",
            "pairedAt": datetime.utcnow(),
            "pairingStatus": "paired"
        }}
    )
    amb_id = amb.get("id") or amb.get("ambulanceId")
    veh_no = amb.get("vehicleNumber") or amb_id
    hosp_name = await _resolve_hospital_name(amb, user)

    return {
        "success": True,
        "isPaired": True,
        "ambulanceId": amb_id,
        "vehicleNumber": veh_no,
        "hospitalName": hosp_name
    }


@router.post("/ambulance/unpair-device")
@legacy_router.post("/ambulance/unpair-device")
async def unpair_device_endpoint(payload: AmbulanceUnpairRequest):
    """Unpair or revoke a tablet device from an ambulance."""
    res = await db.ambulances.update_many(
        {"pairedDeviceId": payload.deviceId.strip()},
        {"$set": {
            "pairedDeviceId": None,
            "pairingStatus": "unpaired",
            "unpairedAt": datetime.utcnow()
        }}
    )
    return {"success": True, "message": "Device unpaired successfully.", "modifiedCount": res.modified_count}


@router.post("/ambulance/driver-login")
@legacy_router.post("/ambulance/driver-login")
async def ambulance_driver_login_endpoint(payload: AmbulanceDriverLoginRequest, response: Response, request: Request):
    """Authenticate driver on an ambulance tablet, strictly verifying authorization for the paired vehicle."""
    res = await login({"username": payload.username, "password": payload.password})
    if not res:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")
    if isinstance(res, dict) and "error" in res:
        err_type = res.get("error")
        detail = res.get("detail", "Authentication failed")
        if err_type in ["USER_NOT_FOUND", "INVALID_PASSWORD"]:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)
        elif err_type in ["ROLE_MISMATCH", "ACCOUNT_NOT_ACTIVE", "UNAUTHORIZED_AMBULANCE"]:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)
        elif err_type == "IDENTIFIER_OR_PASSWORD_MISSING":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)
        else:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)

    user = res.get("user") or {}
    role = _normalize_role(user.get("role") or "")
    if role not in ["driver", "admin"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only authorized emergency vehicle drivers can access Ambulance Mode.")

    # 1. Resolve Paired Ambulance from Device ID
    paired_amb = None
    if payload.deviceId:
        paired_amb = await db.ambulances.find_one({"pairedDeviceId": payload.deviceId.strip()})
        if not paired_amb:
            paired_amb = await db.ambulances.find_one({
                "$or": [
                    {"hardwareDeviceId": payload.deviceId.strip()},
                    {"ambulanceId": payload.deviceId.strip()},
                ]
            })

    # 2. Check Authorization if the Tablet is Paired to an Ambulance
    if paired_amb:
        amb_id = paired_amb.get("id") or paired_amb.get("ambulanceId")
        veh_num = paired_amb.get("vehicleNumber") or amb_id

        # Strict Driver-Ambulance Authorization check
        if role == "driver":
            auth_ok, amb_doc, auth_err = await check_driver_ambulance_authorization(user, amb_id)
            if not auth_ok:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=auth_err
                )

        # If payload requested a specific ambulanceId and it doesn't match the paired tablet, reject
        if payload.ambulanceId and payload.ambulanceId != "AUTO":
            req_amb = payload.ambulanceId.strip().lower()
            paired_identifiers = {
                str(x).strip().lower() for x in [paired_amb.get("id"), paired_amb.get("ambulanceId"), paired_amb.get("vehicleNumber")] if x is not None
            }
            if req_amb not in paired_identifiers:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"This tablet is paired to ambulance '{veh_num}'. Cannot operate unassigned ambulance '{payload.ambulanceId.strip()}' without re-pairing."
                )

        ambulance_id = amb_id
        vehicle_number = veh_num
        hospital_name = await _resolve_hospital_name(paired_amb, user)
    else:
        # If tablet deviceId was provided, but no ambulance is paired to it,
        # reject un-paired tablet login to require proper device pairing via pairing code.
        if payload.deviceId:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Device '{payload.deviceId.strip()}' is not paired to an ambulance. Please complete device pairing using a pairing code before logging in."
            )

        # No deviceId was provided (e.g. web browser or Driver Dashboard handoff).
        # Determine target ambulance from payload.ambulanceId or driver profile without modifying device pairings.
        target_amb_id = payload.ambulanceId if (payload.ambulanceId and payload.ambulanceId != "AUTO") else (user.get("assignedAmbulanceId") or user.get("ambulanceId"))
        if not target_amb_id and user.get("driverId"):
            drv_doc = await db.drivers.find_one({"driverId": user.get("driverId")})
            if drv_doc:
                target_amb_id = drv_doc.get("ambulanceId") or drv_doc.get("assignedAmbulanceId")

        if not target_amb_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This device is not registered to an ambulance, and your driver profile has no assigned vehicle. Please pair the device first."
            )

        if role == "driver":
            auth_ok, amb_doc, auth_err = await check_driver_ambulance_authorization(user, target_amb_id)
            if not auth_ok:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=auth_err)
        else:
            amb_doc = await db.ambulances.find_one({
                "$or": [
                    {"id": target_amb_id},
                    {"ambulanceId": target_amb_id},
                    {"vehicleNumber": target_amb_id}
                ]
            })

        ambulance_id = (amb_doc.get("id") or amb_doc.get("ambulanceId")) if amb_doc else target_amb_id
        vehicle_number = (amb_doc.get("vehicleNumber") if amb_doc else None) or ambulance_id
        hospital_name = await _resolve_hospital_name(amb_doc, user)

    db_user, _ = await _find_user_by_identifier(payload.username)
    has_pin = bool(db_user and db_user.get("pin_hash"))

    is_secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https" or os.getenv("COOKIE_SECURE", "false").lower() == "true"
    response.set_cookie(key="token", value=res["token"], httponly=True, secure=is_secure, samesite="lax", max_age=86400)

    return {
        "token": res["token"],
        "user": user,
        "hasPin": has_pin,
        "ambulanceId": ambulance_id,
        "vehicleNumber": vehicle_number,
        "hospitalName": hospital_name,
        "message": "Driver authenticated successfully."
    }
