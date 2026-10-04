import asyncio
import httpx
from motor.motor_asyncio import AsyncIOMotorClient
import sys
import os

async def run():
    client = AsyncIOMotorClient("mongodb://localhost:27017")
    db = client["green_corridor"]
    
    from jose import jwt
    
    driver = await db.users.find_one({"role": "driver"})
    if not driver:
        print("No driver")
        sys.exit(1)
        
    secret = "green_corridor_jwt_2026_secure_key"
    
    token = jwt.encode({
        "user_id": str(driver["_id"]),
        "role": driver["role"]
    }, secret, algorithm="HS256")
    
    async with httpx.AsyncClient() as c:
        r = await c.get("http://localhost:8000/api/junctions", headers={"Authorization": f"Bearer {token}"})
        print("Status junctions:", r.status_code)
        print("Body junctions:", r.text[:500])

asyncio.run(run())
