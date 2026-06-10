"""Cleanup test driver accounts created by E2E or smoke tests.

Usage examples:
  # list matching accounts (dry-run)
  python scripts/cleanup_test_accounts.py --dry-run

  # delete matching accounts (confirm interactively)
  python scripts/cleanup_test_accounts.py

  # delete without confirmation
  python scripts/cleanup_test_accounts.py --yes

  # specify a different email regex
  python scripts/cleanup_test_accounts.py --pattern '^testdriver\+'

Defaults:
  pattern: ^testdriver\+  (matches emails like testdriver+<hex>@example.com)
"""
import os
import asyncio
import argparse
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv()
MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")


def parse_args():
    p = argparse.ArgumentParser(description="Cleanup test driver accounts from MongoDB")
    p.add_argument("--pattern", default=r"^testdriver\+", help="Regex to match driver emails (default: ^testdriver+)")
    p.add_argument("--dry-run", action="store_true", help="Only list matching accounts without deleting")
    p.add_argument("--yes", action="store_true", help="Do not prompt for confirmation; proceed with deletion")
    return p.parse_args()


async def main():
    args = parse_args()
    client = AsyncIOMotorClient(MONGO_URL)
    db = client.green_corridor

    flt = {"email": {"$regex": args.pattern}, "role": "driver"}
    cursor = db.users.find(flt)
    docs = await cursor.to_list(length=1000)

    if not docs:
        print("No matching test driver accounts found.")
        await client.close()
        return

    print(f"Found {len(docs)} matching driver account(s):")
    for d in docs:
        print(f" - id={d.get('_id')} email={d.get('email')} name={d.get('name')}")

    if args.dry_run:
        print("\nDry run enabled. No accounts were deleted.")
        await client.close()
        return

    if not args.yes:
        ok = input("\nProceed to DELETE these accounts? Type 'yes' to continue: ")
        if ok.strip().lower() != "yes":
            print("Aborted by user.")
            await client.close()
            return

    res = await db.users.delete_many(flt)
    print(f"Deleted {res.deleted_count} account(s).")
    await client.close()


if __name__ == "__main__":
    asyncio.run(main())
