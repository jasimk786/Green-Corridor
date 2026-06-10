"""Simple MongoDB connectivity check using motor (async).
Run:
  python scripts/check_db.py
It will attempt to run an admin ping and list collections in the `green_corridor` db.
"""
import os
import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv()
MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")

async def main():
    client = AsyncIOMotorClient(MONGO_URL)
    try:
        # ping admin
        ping = await client.admin.command("ping")
        print("Mongo ping:", ping)
        db = client.green_corridor
        collections = await db.list_collection_names()
        print(f"Connected to database 'green_corridor'. Collections ({len(collections)}): {collections}")
    except Exception as e:
        print("Connection failed:", str(e))
    finally:
        client.close()

if __name__ == "__main__":
    asyncio.run(main())
