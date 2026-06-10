"""Create or update an admin user in the MongoDB used by this project.
Run:
  python scripts/create_admin.py
Optional env vars:
  MONGO_URL (defaults to mongodb://localhost:27017)
  ADMIN_EMAIL (defaults to admin@example.com)
  ADMIN_PASS (defaults to adminpass)
"""
import os
import asyncio
from datetime import datetime
from passlib.context import CryptContext
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv()
MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@example.com")
ADMIN_PASS = os.getenv("ADMIN_PASS", "adminpass")

pwd_ctx = CryptContext(schemes=["pbkdf2_sha256"], deprecated="auto")

async def main():
    client = AsyncIOMotorClient(MONGO_URL)
    db = client.green_corridor
    hashed = pwd_ctx.hash(ADMIN_PASS)
    now = datetime.utcnow()
    admin = {
        "name": "Admin",
        "email": ADMIN_EMAIL,
        "password": hashed,
        "role": "admin",
        "status": "APPROVED",
        "createdAt": now,
        "updatedAt": now,
    }
    res = await db.users.update_one({"email": ADMIN_EMAIL}, {"$set": admin}, upsert=True)
    if res.upserted_id or res.modified_count:
        print(f"Admin user ensured: {ADMIN_EMAIL}")
    else:
        print(f"Admin user already present and unchanged: {ADMIN_EMAIL}")
    client.close()

if __name__ == "__main__":
    asyncio.run(main())
