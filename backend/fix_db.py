import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
db=AsyncIOMotorClient('mongodb://localhost:27017')['green_corridor']
async def main():
    docs = await db.junctions.find().to_list(100)
    for doc in docs:
        updated = False
        approaches = doc.get("approaches", {})
        for key, appr in approaches.items():
            if appr.get("latitude") and abs(appr["latitude"]) > 90:
                appr["latitude"] = appr["latitude"] / 1000000.0
                updated = True
            if appr.get("longitude") and abs(appr["longitude"]) > 180:
                appr["longitude"] = appr["longitude"] / 1000000.0
                updated = True
        
        if updated:
            await db.junctions.update_one({"_id": doc["_id"]}, {"$set": {"approaches": approaches}})
            print(f"Updated {doc['_id']}")
    print("Done")
asyncio.run(main())
