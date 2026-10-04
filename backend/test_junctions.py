import asyncio
from motor.motor_asyncio import AsyncIOMotorClient

async def run():
    client = AsyncIOMotorClient("mongodb://localhost:27017")
    db = client["green_corridor"]
    
    junctions = await db.junctions.find().to_list(10)
    print("Junctions found:", len(junctions))
    if junctions:
        print(junctions[0])

asyncio.run(run())
