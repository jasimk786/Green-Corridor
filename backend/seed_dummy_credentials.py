import asyncio
from datetime import datetime
from motor.motor_asyncio import AsyncIOMotorClient
from bson import ObjectId
import sys
import os

# Ensure backend directory is in python path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.utils.security import hash_password, verify_password
from app.auth.auth_service import login

MONGO_URL = os.getenv("MONGO_URL") or os.getenv("MONGODB_URL") or "mongodb://localhost:27017/green_corridor"
COMMON_PASSWORD = "Test@1234"

async def seed_dummy_credentials():
    print(f"Connecting to MongoDB at {MONGO_URL}...")
    client = AsyncIOMotorClient(MONGO_URL)
    db = client.get_default_database()
    if db is None or db.name == "admin":
        db = client["green_corridor"]

    pw_hash = hash_password(COMMON_PASSWORD)
    now = datetime.utcnow()

    print("\n--- 1. Setting up Hospital ---")
    hospital = await db.hospitals.find_one({"registrationNumber": "HOSP-2026-001"})
    hospital_data = {
        "name": "Mission Hospital",
        "email": "central-hospital-2026@example.com",
        "phone": "+91 83104 39565",
        "contactNumber": "+91 83104 39565",
        "address": "1 Main Street, Mysore, Karnataka 570001",
        "registrationNumber": "HOSP-2026-001",
        "status": "VERIFIED",
        "latitude": 12.320427,
        "longitude": 76.6500703,
        "type": "Private",
        "updatedAt": now.isoformat()
    }
    if hospital:
        hospital_id = str(hospital["_id"])
        await db.hospitals.update_one({"_id": hospital["_id"]}, {"$set": hospital_data})
        print(f"  Updated existing verified hospital: {hospital_id} ({hospital_data['name']})")
    else:
        hospital_data["createdAt"] = now.isoformat()
        res = await db.hospitals.insert_one(hospital_data)
        hospital_id = str(res.inserted_id)
        print(f"  Created verified hospital: {hospital_id} ({hospital_data['name']})")

    print("\n--- 2. Setting up Ambulances ---")
    # Ambulance 1: AMB-001 (assigned to DRV-001)
    amb1 = await db.ambulances.find_one({"$or": [{"id": "AMB-001"}, {"ambulanceId": "AMB-001"}]})
    amb1_data = {
        "id": "AMB-001",
        "ambulanceId": "AMB-001",
        "vehicleNumber": "KA-09-EM-108",
        "vehicleType": "Advanced Life Support (ALS)",
        "vehicleModel": "Force Traveller 3350",
        "baseLocation": "Mission Hospital, Mysore",
        "hospitalId": hospital_id,
        "assignedDriverId": "DRV-001",
        "status": "Available",
        "gcComponentIds": "GC-BOX-001",
        "details": "Equipped with defibrillator, ventilator, multi-para monitor, oxygen cylinder",
        "insuranceExpiry": "2027-12-31",
        "fitnessExpiry": "2027-12-31",
        "updatedAt": now
    }
    if amb1:
        await db.ambulances.update_one({"_id": amb1["_id"]}, {"$set": amb1_data})
        print(f"  Updated ambulance AMB-001 ({amb1_data['vehicleNumber']})")
    else:
        amb1_data["createdAt"] = now
        await db.ambulances.insert_one(amb1_data)
        print(f"  Created ambulance AMB-001 ({amb1_data['vehicleNumber']})")

    # Ambulance 2: AMB-002 (backup/secondary)
    amb2 = await db.ambulances.find_one({"$or": [{"id": "AMB-002"}, {"ambulanceId": "AMB-002"}]})
    amb2_data = {
        "id": "AMB-002",
        "ambulanceId": "AMB-002",
        "vehicleNumber": "KA-09-EM-109",
        "vehicleType": "Basic Life Support (BLS)",
        "vehicleModel": "Tata Winger",
        "baseLocation": "Mission Hospital, Mysore",
        "hospitalId": hospital_id,
        "assignedDriverId": "DRV-002",
        "status": "Available",
        "gcComponentIds": "GC-BOX-002",
        "details": "Basic trauma response, oxygen supply, stretcher",
        "insuranceExpiry": "2027-12-31",
        "fitnessExpiry": "2027-12-31",
        "updatedAt": now
    }
    if amb2:
        await db.ambulances.update_one({"_id": amb2["_id"]}, {"$set": amb2_data})
        print(f"  Updated ambulance AMB-002 ({amb2_data['vehicleNumber']})")
    else:
        amb2_data["createdAt"] = now
        await db.ambulances.insert_one(amb2_data)
        print(f"  Created ambulance AMB-002 ({amb2_data['vehicleNumber']})")

    # Ambulance 3: AMB-0111 (assigned to DRV-0111)
    amb111 = await db.ambulances.find_one({"$or": [{"id": "AMB-0111"}, {"ambulanceId": "AMB-0111"}]})
    amb111_data = {
        "id": "AMB-0111",
        "ambulanceId": "AMB-0111",
        "vehicleNumber": "KA-09-EM-111",
        "vehicleType": "Advanced Life Support (ALS)",
        "vehicleModel": "Force Traveller 3350",
        "baseLocation": "Mission Hospital, Mysore",
        "hospitalId": hospital_id,
        "hospitalName": "Mission Hospital",
        "assignedDriverId": "DRV-0111",
        "status": "Available",
        "gcComponentIds": "GC-BOX-0111",
        "details": "Equipped with defibrillator, ventilator, multi-para monitor, oxygen cylinder",
        "insuranceExpiry": "2027-12-31",
        "fitnessExpiry": "2027-12-31",
        "updatedAt": now
    }
    if amb111:
        await db.ambulances.update_one({"_id": amb111["_id"]}, {"$set": amb111_data})
        print(f"  Updated ambulance AMB-0111 ({amb111_data['vehicleNumber']})")
    else:
        amb111_data["createdAt"] = now
        await db.ambulances.insert_one(amb111_data)
        print(f"  Created ambulance AMB-0111 ({amb111_data['vehicleNumber']})")

    print("\n--- 3. Setting up System Admin ---")
    admin_doc = {
        "name": "System Administrator",
        "email": "admin@greencorridor.com",
        "username": "admin",
        "role": "admin",
        "status": "ACTIVE",
        "mustChangePassword": False,
        "password_hash": pw_hash,
        "updatedAt": now,
        "updated_at": now
    }
    existing_admin = await db.admins.find_one({"$or": [{"username": "admin"}, {"email": "admin@greencorridor.com"}, {"email": "admin@example.com"}]})
    if existing_admin:
        await db.admins.update_one({"_id": existing_admin["_id"]}, {"$set": admin_doc})
        print(f"  Updated admin user: username='admin', email='{existing_admin.get('email', 'admin@greencorridor.com')}'")
    else:
        admin_doc["created_at"] = now
        admin_doc["createdAt"] = now
        await db.admins.insert_one(admin_doc)
        print("  Created admin user: username='admin', email='admin@greencorridor.com'")

    print("\n--- 4. Setting up TMC Operator ---")
    operator_doc = {
        "name": "TMC Operator User",
        "email": "operator@greencorridor.com",
        "username": "tmc_operator",
        "role": "tmc-operator",
        "status": "ACTIVE",
        "tmcRole": "operator",
        "mustChangePassword": False,
        "password_hash": pw_hash,
        "updatedAt": now
    }
    existing_operator = await db.tmc_users.find_one({"$or": [{"username": "tmc_operator"}, {"email": "operator@greencorridor.com"}]})
    if existing_operator:
        await db.tmc_users.update_one(
            {"_id": existing_operator["_id"]},
            {"$set": operator_doc, "$unset": {"removalReason": "", "removedAt": ""}}
        )
        print("  Updated TMC operator: username='tmc_operator', email='operator@greencorridor.com'")
    else:
        operator_doc["createdAt"] = now
        await db.tmc_users.insert_one(operator_doc)
        print("  Created TMC operator: username='tmc_operator', email='operator@greencorridor.com'")

    # Also make sure existing jasim-80 is active with the same password
    jasim_80 = await db.tmc_users.find_one({"username": "jasim-80"})
    if jasim_80:
        await db.tmc_users.update_one({"_id": jasim_80["_id"]}, {"$set": {"password_hash": pw_hash, "status": "ACTIVE", "mustChangePassword": False}})
        print("  Also updated existing TMC operator 'jasim-80' with test password")

    print("\n--- 5. Setting up TMC Supervisor ---")
    supervisor_doc = {
        "name": "TMC Supervisor User",
        "email": "supervisor@greencorridor.com",
        "username": "tmc_supervisor",
        "role": "tmc-supervisor",
        "status": "ACTIVE",
        "tmcRole": "supervisor",
        "mustChangePassword": False,
        "password_hash": pw_hash,
        "updatedAt": now
    }
    existing_supervisor = await db.tmc_users.find_one({"$or": [{"username": "tmc_supervisor"}, {"email": "supervisor@greencorridor.com"}]})
    if existing_supervisor:
        await db.tmc_users.update_one(
            {"_id": existing_supervisor["_id"]},
            {"$set": supervisor_doc, "$unset": {"removalReason": "", "removedAt": ""}}
        )
        print("  Updated TMC supervisor: username='tmc_supervisor', email='supervisor@greencorridor.com'")
    else:
        supervisor_doc["createdAt"] = now
        await db.tmc_users.insert_one(supervisor_doc)
        print("  Created TMC supervisor: username='tmc_supervisor', email='supervisor@greencorridor.com'")

    # Also make sure existing jasim-79 is active with the same password
    jasim_79 = await db.tmc_users.find_one({"username": "jasim-79"})
    if jasim_79:
        await db.tmc_users.update_one({"_id": jasim_79["_id"]}, {"$set": {"password_hash": pw_hash, "status": "ACTIVE", "mustChangePassword": False}})
        print("  Also updated existing TMC supervisor 'jasim-79' with test password")

    print("\n--- 6. Setting up Medical Officer ---")
    mo_doc = {
        "name": "Dr. Sarah Rao",
        "email": "doctor@greencorridor.com",
        "username": "medical_officer",
        "role": "medical-officer",
        "status": "ACTIVE",
        "hospitalId": hospital_id,
        "hospitalName": "Mission Hospital",
        "hospitalVerified": True,
        "mustChangePassword": False,
        "password_hash": pw_hash,
        "updatedAt": now
    }
    existing_mo = await db.medical_officers.find_one({"$or": [{"username": "medical_officer"}, {"email": "doctor@greencorridor.com"}]})
    if existing_mo:
        await db.medical_officers.update_one(
            {"_id": existing_mo["_id"]},
            {"$set": mo_doc, "$unset": {"removalReason": "", "removedAt": ""}}
        )
        print("  Updated Medical Officer: username='medical_officer', email='doctor@greencorridor.com'")
    else:
        mo_doc["createdAt"] = now
        await db.medical_officers.insert_one(mo_doc)
        print("  Created Medical Officer: username='medical_officer', email='doctor@greencorridor.com'")

    # Also make sure existing rohi-13 is active with the same password and hospital link
    rohi_13 = await db.medical_officers.find_one({"username": "rohi-13"})
    if rohi_13:
        await db.medical_officers.update_one(
            {"_id": rohi_13["_id"]},
            {"$set": {"password_hash": pw_hash, "status": "ACTIVE", "hospitalId": hospital_id, "hospitalName": "Mission Hospital", "hospitalVerified": True, "mustChangePassword": False}}
        )
        print("  Also updated existing Medical Officer 'rohi-13' with test password and linked hospital")

    print("\n--- 7. Setting up Ambulance Drivers ---")
    # Driver 1: DRV-001 (Ramesh Kumar)
    driver_doc = {
        "name": "Ramesh Kumar (Ambulance Driver)",
        "email": "driver@greencorridor.com",
        "username": "driver",
        "driverId": "DRV-001",
        "id": "DRV-001",
        "mobileNumber": "+91 98765 43210",
        "phone": "+91 98765 43210",
        "address": "12 Gandhi Square, Mysore, Karnataka",
        "licenseNumber": "KA-09-2020-0012345",
        "licenseId": "KA-09-2020-0012345",
        "licenseExpiry": "2032-12-31",
        "drivingExperience": "6",
        "employmentId": "EMP-DRV-001",
        "ambulanceId": "AMB-001",
        "assignedAmbulanceId": "AMB-001",
        "ambulanceNumber": "KA-09-EM-108",
        "role": "driver",
        "status": "ACTIVE",
        "hospitalId": hospital_id,
        "hospitalName": "Mission Hospital",
        "mustChangePassword": False,
        "password_hash": pw_hash,
        "updatedAt": now
    }

    # Find driver by driverId "DRV-001" or email
    existing_drv = await db.drivers.find_one({"$or": [{"driverId": "DRV-001"}, {"id": "DRV-001"}, {"email": "driver@greencorridor.com"}]})
    if existing_drv:
        await db.drivers.update_one({"_id": existing_drv["_id"]}, {"$set": driver_doc, "$unset": {"password": ""}})
        driver_oid = existing_drv["_id"]
        print(f"  Updated driver in db.drivers: driverId='DRV-001', ambulanceId='AMB-001'")
    else:
        driver_doc["createdAt"] = now
        res = await db.drivers.insert_one(driver_doc)
        driver_oid = res.inserted_id
        print(f"  Created driver in db.drivers: driverId='DRV-001', ambulanceId='AMB-001'")

    # Ensure sync in db.users collection as well
    existing_user_drv = await db.users.find_one({"$or": [{"driverId": "DRV-001"}, {"id": "DRV-001"}, {"_id": driver_oid}]})
    if existing_user_drv:
        await db.users.update_one({"_id": existing_user_drv["_id"]}, {"$set": driver_doc, "$unset": {"password": ""}})
        print(f"  Synced driver in db.users: driverId='DRV-001'")
    else:
        driver_doc["_id"] = driver_oid
        await db.users.insert_one(driver_doc)
        print(f"  Inserted driver in db.users with matching _id")

    # Clear any stale active trip for driver to ensure clean state
    await db.trips.update_many(
        {"driverId": str(driver_oid), "status": "ACTIVE"},
        {"$set": {"status": "COMPLETED", "completedAt": now.isoformat()}}
    )

    # Driver 2: DRV-0111 (Jasim Hussain K)
    driver_111_doc = {
        "name": "Jasim Hussain K",
        "email": "jasimhussain124@gmail.com",
        "username": "drv_0111",
        "driverId": "DRV-0111",
        "id": "DRV-0111",
        "mobileNumber": "+91 83104 39565",
        "phone": "+91 83104 39565",
        "address": "1 Main Street, Mysore, Karnataka",
        "licenseNumber": "DL09876",
        "licenseId": "DL09876",
        "licenseExpiry": "2032-12-31",
        "drivingExperience": "5",
        "employmentId": "EMP-DRV-0111",
        "ambulanceId": "AMB-0111",
        "assignedAmbulanceId": "AMB-0111",
        "ambulanceNumber": "KA-09-EM-111",
        "role": "driver",
        "status": "ACTIVE",
        "hospitalId": hospital_id,
        "hospitalName": "Mission Hospital",
        "mustChangePassword": False,
        "password_hash": pw_hash,
        "updatedAt": now
    }

    existing_drv111 = await db.drivers.find_one({"$or": [{"driverId": "DRV-0111"}, {"id": "DRV-0111"}, {"email": "jasimhussain124@gmail.com"}]})
    if existing_drv111:
        await db.drivers.update_one({"_id": existing_drv111["_id"]}, {"$set": driver_111_doc, "$unset": {"password": ""}})
        driver_111_oid = existing_drv111["_id"]
        print(f"  Updated driver in db.drivers: driverId='DRV-0111', ambulanceId='AMB-0111'")
    else:
        driver_111_doc["createdAt"] = now
        res111 = await db.drivers.insert_one(driver_111_doc)
        driver_111_oid = res111.inserted_id
        print(f"  Created driver in db.drivers: driverId='DRV-0111', ambulanceId='AMB-0111'")

    existing_user_drv111 = await db.users.find_one({"$or": [{"driverId": "DRV-0111"}, {"id": "DRV-0111"}, {"_id": driver_111_oid}, {"email": "jasimhussain124@gmail.com"}]})
    if existing_user_drv111:
        await db.users.update_one({"_id": existing_user_drv111["_id"]}, {"$set": driver_111_doc, "$unset": {"password": ""}})
        print(f"  Synced driver in db.users: driverId='DRV-0111'")
    else:
        driver_111_doc["_id"] = driver_111_oid
        await db.users.insert_one(driver_111_doc)
        print(f"  Inserted driver in db.users with matching _id")

    # Clear any stale active trip for driver 111
    await db.trips.update_many(
        {"driverId": str(driver_111_oid), "status": "ACTIVE"},
        {"$set": {"status": "COMPLETED", "completedAt": now.isoformat()}}
    )

    print("\n--- 7b. Purging Any Plaintext Passwords and Stale Hashes Across Collections ---")
    for coll_name in ["users", "drivers", "admins", "tmc_users", "medical_officers"]:
        coll = getattr(db, coll_name)
        res = await coll.update_many(
            {"$or": [
                {"password": {"$exists": True}},
                {"legacy_password_hash": {"$exists": True}},
                {"compat_password_hash": {"$exists": True}}
            ]},
            {"$unset": {"password": "", "legacy_password_hash": "", "compat_password_hash": ""}}
        )
        if res.modified_count > 0:
            print(f"  Purged plaintext passwords & stale hashes from {coll_name}: {res.modified_count} documents updated")

    print("\n--- 8. Verifying Logins for All Actors ---")
    test_cases = [
        {"actor": "System Admin", "payload": {"username": "admin", "password": COMMON_PASSWORD, "role": "admin"}},
        {"actor": "System Admin (by email)", "payload": {"email": "admin@greencorridor.com", "password": COMMON_PASSWORD, "role": "admin"}},
        {"actor": "TMC Operator", "payload": {"username": "tmc_operator", "password": COMMON_PASSWORD, "role": "tmc-operator"}},
        {"actor": "TMC Supervisor", "payload": {"username": "tmc_supervisor", "password": COMMON_PASSWORD, "role": "tmc-supervisor"}},
        {"actor": "Medical Officer", "payload": {"username": "medical_officer", "password": COMMON_PASSWORD, "role": "medical-officer"}},
        {"actor": "Medical Officer (by email)", "payload": {"email": "doctor@greencorridor.com", "password": COMMON_PASSWORD, "role": "medical-officer"}},
        {"actor": "Ambulance Driver DRV-001", "payload": {"driverId": "DRV-001", "password": COMMON_PASSWORD, "role": "driver", "ambulanceId": "AMB-001"}},
        {"actor": "Ambulance Driver DRV-001 (by email)", "payload": {"email": "driver@greencorridor.com", "password": COMMON_PASSWORD, "role": "driver", "ambulanceId": "AMB-001"}},
        {"actor": "Ambulance Driver DRV-001 (case-insensitive 'drv-001')", "payload": {"driverId": "drv-001", "password": COMMON_PASSWORD, "role": "driver", "ambulanceId": "AMB-001"}},
        {"actor": "Ambulance Driver DRV-0111", "payload": {"driverId": "DRV-0111", "password": COMMON_PASSWORD, "role": "driver", "ambulanceId": "AMB-0111"}},
        {"actor": "Ambulance Driver DRV-0111 (by email)", "payload": {"email": "jasimhussain124@gmail.com", "password": COMMON_PASSWORD, "role": "driver", "ambulanceId": "AMB-0111"}},
        {"actor": "Ambulance Driver DRV-0111 (by username 'drv_0111')", "payload": {"username": "drv_0111", "password": COMMON_PASSWORD, "role": "driver", "ambulanceId": "AMB-0111"}},
        {"actor": "Ambulance Driver DRV-0111 (case-insensitive 'drv-0111')", "payload": {"driverId": "drv-0111", "password": COMMON_PASSWORD, "role": "driver", "ambulanceId": "AMB-0111"}},
    ]

    all_passed = True
    for tc in test_cases:
        res = await login(tc["payload"])
        if res and "token" in res and res.get("user"):
            user = res["user"]
            print(f"  [PASS] {tc['actor']}: authenticated as role='{user.get('role')}', name='{user.get('name')}', mustChangePassword={user.get('mustChangePassword')}")
        else:
            print(f"  [FAIL] {tc['actor']}: login failed! Response: {res}")
            all_passed = False

    print("\n--- 8b. Verifying Strict Cryptographic Rejection of Invalid Passwords ---")
    neg_cases = [
        {"actor": "Ambulance Driver DRV-001 with invalid legacy password Jasim@7867", "payload": {"driverId": "DRV-001", "password": "Jasim@7867", "role": "driver", "ambulanceId": "AMB-001"}},
        {"actor": "Ambulance Driver DRV-0111 with invalid legacy password Jasim@7867", "payload": {"driverId": "DRV-0111", "password": "Jasim@7867", "role": "driver", "ambulanceId": "AMB-0111"}},
    ]
    for tc in neg_cases:
        res = await login(tc["payload"])
        if res and res.get("error") == "INVALID_PASSWORD":
            print(f"  [PASS] {tc['actor']}: correctly rejected with INVALID_PASSWORD.")
        else:
            print(f"  [FAIL] {tc['actor']}: expected INVALID_PASSWORD rejection but got: {res}")
            all_passed = False

    if all_passed:
        print("\nAll dummy credentials configured and verified successfully!")
    else:
        print("\nSome logins failed. Please check logs above.")

if __name__ == "__main__":
    asyncio.run(seed_dummy_credentials())

