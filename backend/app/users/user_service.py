from app.database.mongodb import db
from app.utils.serializers import doc_to_dict
from bson import ObjectId
from datetime import datetime


async def get_pending_drivers(limit: int = 100):
    cursor = db.users.find({"status": "PENDING"}).sort("createdAt", -1).limit(limit)
    docs = await cursor.to_list(length=limit)
    return [doc_to_dict(d) for d in docs]


async def approve_driver(driver_id: str):
    try:
        oid = ObjectId(driver_id)
    except Exception:
        return False
    res = await db.users.update_one({"_id": oid}, {"$set": {"status": "APPROVED", "updatedAt": datetime.utcnow()}})
    return res.modified_count > 0


async def reject_driver(driver_id: str):
    try:
        oid = ObjectId(driver_id)
    except Exception:
        return False
    res = await db.users.delete_one({"_id": oid})
    return res.deleted_count > 0


async def get_approved_drivers(limit: int = 100):
    cursor = db.users.find({"status": "APPROVED", "role": "driver"}).sort("updatedAt", -1).limit(limit)
    docs = await cursor.to_list(length=limit)
    return [doc_to_dict(d) for d in docs]


async def disable_driver(driver_id: str):
    try:
        oid = ObjectId(driver_id)
    except Exception:
        return False
    res = await db.users.update_one({"_id": oid}, {"$set": {"status": "DISABLED", "updatedAt": datetime.utcnow()}})
    return res.modified_count > 0
