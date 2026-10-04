import asyncio
from motor.motor_asyncio import AsyncIOMotorClient

async def run():
    client = AsyncIOMotorClient("mongodb://localhost:27017")
    db = client["green_corridor"]
    driver = await db.users.find_one({"role": "driver"})
    print("Driver:", driver)

asyncio.run(run())
