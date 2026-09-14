#!/usr/bin/env python
import re

with open(r"d:\project\green-corridor\backend\app\auth\auth_service.py", "r") as f:
    content = f.read()

# Replace the problematic section
old = """    safe_user.pop("password_hash", None)
    safe_user.pop("password", None)

    await db.users.update_one(
    await getattr(db, coll_name).update_one(
        {"_id": user["_id"]},
        {"$set": {"last_login": datetime.utcnow(), "updatedAt": datetime.utcnow()}}
    )"""

new = """    safe_user.pop("password_hash", None)
    safe_user.pop("password", None)

    await getattr(db, coll_name).update_one(
        {"_id": user["_id"]},
        {"$set": {"last_login": datetime.utcnow(), "updatedAt": datetime.utcnow()}}
    )"""

if old in content:
    content = content.replace(old, new)
    with open(r"d:\project\green-corridor\backend\app\auth\auth_service.py", "w") as f:
        f.write(content)
    print("Fixed!")
else:
    print("Pattern not found")
    # Show what's around line 128-135
    lines = content.split('\n')
    for i in range(127, 136):
        print(f"{i+1}: {lines[i]!r}")