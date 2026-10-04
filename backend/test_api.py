import asyncio
import httpx
from motor.motor_asyncio import AsyncIOMotorClient
import sys

async def run():
    client = AsyncIOMotorClient("mongodb://localhost:27017")
    db = client["green_corridor"]
    
    # Get a driver token
    from jose import jwt
    import os
    
    driver = await db.users.find_one({"role": "driver"})
    if not driver:
        print("No driver")
        sys.exit(1)
        
    secret = os.getenv("JWT_SECRET", "super-secret-key-change-in-production")
    
    token = jwt.encode({
        "user_id": str(driver["_id"]),
        "username": driver["username"],
        "role": driver["role"]
    }, secret, algorithm="HS256")
    
    async with httpx.AsyncClient() as c:
        r = await c.get("http://localhost:8000/api/junctions", headers={"Authorization": f"Bearer {token}"})
        print("Status:", r.status_code)
        print("Body:", r.text[:200])
        
        r2 = await c.get("http://localhost:8000/api/tmc/signals", headers={"Authorization": f"Bearer {token}"})
        print("Signals Status:", r2.status_code)

asyncio.run(run())
