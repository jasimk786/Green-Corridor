from app.database.mongodb import db
from app.utils.security import hash_password, verify_password, create_token
from app.utils.serializers import doc_to_dict
from app.models.schemas import DriverSignup
from datetime import datetime
from typing import Optional, Any, Dict
from bson import ObjectId


USER_COLLECTIONS = ["admins", "tmc_users", "medical_officers", "drivers"]


def _normalize_role(role: Optional[str]) -> str:
    if not role:
        return "driver"
    normalized = str(role).strip().lower().replace(" ", "-")
    aliases = {
        "tmc_operator": "tmc-operator",
        "tmc-operator": "tmc-operator",
        "tmc_supervisor": "tmc-supervisor",
        "tmc-supervisor": "tmc-supervisor",
        "tmc": "tmc-operator",
        "medical_officer": "medical-officer",
        "medical-officer": "medical-officer",
        "medicalofficer": "medical-officer",
        "doctor": "medical-officer",
        "admin": "admin",
        "driver": "driver",
    }
    return aliases.get(normalized, normalized)


async def _find_user_by_identifier(identifier: str):
    if not identifier:
        return None
    identifier = identifier.strip()
    query = {
        "$or": [
            {"email": identifier},
            {"username": identifier},
            {"driverId": identifier},
            {"email": {"$regex": f"^{identifier}$", "$options": "i"}},
        ]
    }
    # Search in users collection first
    user = await db.users.find_one(query)
    if user:
        return user, "users"
    # Search in other collections
    for coll_name in USER_COLLECTIONS:
        coll = getattr(db, coll_name)
        if coll_name == "users":
            continue
        user = await coll.find_one(query)
        if user:
            return user, coll_name
    return None, None


async def signup_driver(data: DriverSignup):
    existing_user = await db.users.find_one({"email": data.email})
    existing_driver = await db.drivers.find_one({"email": data.email})
    if existing_user or existing_driver:
        raise ValueError("Email already registered")

    doc = data.dict()
    doc["password_hash"] = hash_password(doc.pop("password"))
    doc["password"] = None
    doc["role"] = "driver"
    doc["status"] = "PENDING"
    now = datetime.utcnow()
    doc["createdAt"] = now
    doc["updatedAt"] = now
    driver_doc = doc.copy()
    result = await db.users.insert_one(doc)
    
    # Make sure driver_doc has the same _id
    driver_doc["_id"] = result.inserted_id
    await db.drivers.insert_one(driver_doc)
    return {"id": str(result.inserted_id)}


async def login(data: Dict[str, Any]):
    identifier = (
        data.get("email") or data.get("username") or
        data.get("driverId") or data.get("user_id") or ""
    ).strip()
    password = data.get("password", "")

    if not identifier or not password:
        return None

    user, coll_name = await _find_user_by_identifier(identifier)
    if not user:
        return None

    stored_hash = user.get("password_hash") or user.get("password")
    if not stored_hash or not verify_password(password, stored_hash):
        return None

    role = _normalize_role(user.get("role"))
    requested_role = _normalize_role(data.get("role")) if data.get("role") else None

    # If a role was requested, it must match the user's actual role
    if requested_role and requested_role != role:
        return None

    user_status = str(user.get("status", "PENDING")).upper()
    if user_status not in {"ACTIVE", "APPROVED"}:
        return {
            "status": "ACCOUNT_NOT_ACTIVE",
            "message": "Your account is not active. Please contact the administrator.",
        }

    token = create_token({
        "user_id": str(user["_id"]),
        "role": role,
        "email": user.get("email") or user.get("username"),
        "hospital_id": user.get("hospitalId"),
    })

    safe_user = doc_to_dict(user)
    safe_user["role"] = role
    safe_user["id"] = str(user["_id"])
    safe_user["name"] = (
        safe_user.get("name") or safe_user.get("full_name") or
        safe_user.get("username") or safe_user.get("email")
    )
    safe_user["email"] = safe_user.get("email") or safe_user.get("username")
    safe_user["mustChangePassword"] = user.get("mustChangePassword", False)
    safe_user.pop("password_hash", None)
    safe_user.pop("password", None)

    await getattr(db, coll_name).update_one(
        {"_id": user["_id"]},
        {"$set": {"last_login": datetime.utcnow(), "updatedAt": datetime.utcnow()}}
    )

    return {"token": token, "user": safe_user}


async def get_user_by_id(user_id: str):
    if not user_id:
        return None
    try:
        oid = ObjectId(user_id)
        user = await db.users.find_one({"_id": oid})
        if user:
            return user
    except Exception:
        return None
        
    for coll_name in USER_COLLECTIONS:
        coll = getattr(db, coll_name)
        user = await coll.find_one({"_id": oid})
        if user:
            return user
    return None


async def get_current_user(user_id: str):
    user = await get_user_by_id(user_id)
    if not user:
        return None
    safe_user = doc_to_dict(user)
    safe_user["role"] = _normalize_role(safe_user.get("role"))
    safe_user["id"] = str(user["_id"])
    safe_user["name"] = (
        safe_user.get("name") or safe_user.get("full_name") or
        safe_user.get("username") or safe_user.get("email")
    )
    safe_user["mustChangePassword"] = user.get("mustChangePassword", False)
    safe_user.pop("password_hash", None)
    safe_user.pop("password", None)
    return safe_user
