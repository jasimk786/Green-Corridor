import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
db=AsyncIOMotorClient('mongodb://localhost:27017')['green_corridor']
async def main():
    docs = await db.junctions.find().to_list(10)
    print(docs)
asyncio.run(main())
