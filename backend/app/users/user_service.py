import secrets
import string
from app.database.mongodb import db
from app.utils.serializers import doc_to_dict
from app.utils.security import hash_password
from bson import ObjectId
from datetime import datetime


def _new_password() -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(14))


def _new_id(prefix: str) -> str:
    return f"{prefix}-{secrets.token_hex(4).upper()}"


async def _unique_id(field: str, prefix: str) -> str:
    while True:
        value = _new_id(prefix)
        if not await db.drivers.find_one({field: value}):
            return value


async def get_pending_drivers(limit: int = 100):
    cursor = db.drivers.find({"status": "PENDING"}).sort("createdAt", -1).limit(limit)
    docs = await cursor.to_list(length=limit)
    return [doc_to_dict(d) for d in docs]


async def approve_driver(driver_id: str):
    try:
        oid = ObjectId(driver_id)
    except Exception:
        return None
    driver = await db.drivers.find_one({"_id": oid})
    if not driver:
        return None
    driver_id_val = driver.get("driverId") or await _unique_id("driverId", "DRV")
    ambulance_id = driver.get("ambulanceId") or driver.get("ambulanceNumber") or await _unique_id("ambulanceId", "AMB")
    password = _new_password()
    await db.drivers.update_one(
        {"_id": oid},
        {"$set": {
            "status": "APPROVED",
            "driverId": driver_id_val,
            "ambulanceId": ambulance_id,
            "ambulanceNumber": ambulance_id,
            "password_hash": hash_password(password),
            "updatedAt": datetime.utcnow(),
        }}
    )
    return {"driverId": driver_id_val, "ambulanceId": ambulance_id, "temporaryPassword": password}


async def reject_driver(driver_id: str):
    try:
        oid = ObjectId(driver_id)
    except Exception:
        return False
    res = await db.drivers.delete_one({"_id": oid})
    return res.deleted_count > 0


async def get_approved_drivers(limit: int = 100):
    cursor = db.drivers.find(
        {"status": {"$in": ["ACTIVE", "APPROVED"]}}
    ).sort("updatedAt", -1).limit(limit)
    docs = await cursor.to_list(length=limit)
    return [doc_to_dict(d) for d in docs]


async def disable_driver(driver_id: str):
    try:
        oid = ObjectId(driver_id)
    except Exception:
        return False
    res = await db.drivers.update_one({"_id": oid}, {"$set": {"status": "DISABLED", "updatedAt": datetime.utcnow()}})
    return res.modified_count > 0
