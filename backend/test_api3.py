import asyncio
import httpx
from motor.motor_asyncio import AsyncIOMotorClient
import sys

async def run():
    client = AsyncIOMotorClient("mongodb://localhost:27017")
    db = client["green_corridor"]
    
    driver = await db.users.find_one({"role": "driver"})
    if not driver:
        print("No driver")
        sys.exit(1)
        
    username = driver["username"]
    # I don't know the password...
    print("Driver username:", username)
    print("Driver doc:", driver)

asyncio.run(run())
