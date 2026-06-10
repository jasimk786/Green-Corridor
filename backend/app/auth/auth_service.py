from app.database.mongodb import db
from app.utils.security import hash_password, verify_password, create_token
from app.utils.serializers import doc_to_dict
from app.models.schemas import DriverSignup
from datetime import datetime


async def signup_driver(data: DriverSignup):
    # ensure email uniqueness
    existing = await db.users.find_one({"email": data.email})
    if existing:
        raise ValueError("Email already registered")

    doc = data.dict()
    doc["password"] = hash_password(doc.pop("password"))
    doc["role"] = "driver"
    doc["status"] = "PENDING"
    now = datetime.utcnow()
    doc["createdAt"] = now
    doc["updatedAt"] = now
    result = await db.users.insert_one(doc)
    return {"id": str(result.inserted_id)}


async def login(data):
    user = await db.users.find_one({"email": data["email"]})
    if not user:
        return None
    if not verify_password(data["password"], user["password"]):
        return None
    if user.get("status") != "APPROVED":
        return "NOT_APPROVED"
    token = create_token({"user_id": str(user["_id"]), "role": user.get("role", "driver")})
    # remove sensitive fields
    from app.utils.serializers import doc_to_dict
    safe_user = doc_to_dict(user)
    return {"token": token, "user": safe_user}
