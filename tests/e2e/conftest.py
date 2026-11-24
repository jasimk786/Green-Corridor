# -*- coding: utf-8 -*-
"""Root pytest fixtures and configuration for PulseCorridorEx E2E Test Suite.

Provides:
- sys.path setup to include backend package
- Real MongoDB connection verification and deterministic database seeding
- AsyncClient fixture with in-process ASGITransport
- Rate-limit reset autouse fixture
- Automatic cleanup fixture for test artifacts
"""

import sys
import os
from pathlib import Path
from datetime import datetime, timedelta
import asyncio
import pytest
from httpx import AsyncClient, ASGITransport

# 1. Path injection: ensure 'backend' directory is on sys.path
REPO_ROOT = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# 2. Environment variables loading
from dotenv import load_dotenv
env_path = BACKEND_DIR / ".env"
if env_path.exists():
    load_dotenv(dotenv_path=env_path)

os.environ.setdefault("MONGODB_URL", "mongodb://localhost:27017")
os.environ.setdefault("DATABASE_NAME", "green_corridor")
os.environ.setdefault("JWT_SECRET", "green_corridor_jwt_2026_secure_key")
os.environ.setdefault("SECRET_KEY", "green_corridor_jwt_2026_secure_key")
os.environ.setdefault("JWT_ALGORITHM", "HS256")

# 3. Application and DB imports
from app.main import app
from app.database.mongodb import db
from app.utils.security import hash_password, create_token
from app.auth import auth_routes


@pytest.fixture(scope="session")
def anyio_backend():
    return "asyncio"


@pytest.fixture(scope="function", autouse=True)
async def seed_baseline_test_data():
    """Verify MongoDB connectivity and seed required baseline entities before each test."""
    now = datetime.utcnow()
    pw_hash = hash_password("Test@1234")
    compat_pw_hash = hash_password("Jasim@7867")

    # Verify DB connectivity
    try:
        await db.command("ping")
    except Exception as e:
        pytest.fail(f"MongoDB connection to localhost:27017 failed: {e}")

    # Seed Hospital HOSP-2026-001 (Mission Hospital)
    hosp = await db.hospitals.find_one({"registrationNumber": "HOSP-2026-001"})
    if not hosp:
        res = await db.hospitals.insert_one({
            "name": "Mission Hospital",
            "registrationNumber": "HOSP-2026-001",
            "address": "123 Emergency Way, Mysore",
            "status": "VERIFIED",
            "city": "Mysore",
            "state": "Karnataka",
            "latitude": 12.3150,
            "longitude": 76.6500,
            "createdAt": now.isoformat()
        })
        hospital_id = str(res.inserted_id)
    else:
        hospital_id = str(hosp["_id"])

    # Seed Ambulances: AMB-001, AMB-002, AMB-0111
    await db.ambulances.update_one(
        {"$or": [{"id": "AMB-001"}, {"ambulanceId": "AMB-001"}]},
        {"$set": {
            "id": "AMB-001",
            "ambulanceId": "AMB-001",
            "vehicleNumber": "KA-09-EM-108",
            "vehicleType": "ALS",
            "hospitalId": hospital_id,
            "hospitalName": "Mission Hospital",
            "assignedDriverId": "DRV-001",
            "pairedDeviceId": "TAB-001",
            "pairingStatus": "paired",
            "updatedAt": now
        }},
        upsert=True
    )

    await db.ambulances.update_one(
        {"$or": [{"id": "AMB-002"}, {"ambulanceId": "AMB-002"}]},
        {"$set": {
            "id": "AMB-002",
            "ambulanceId": "AMB-002",
            "vehicleNumber": "KA-09-EM-109",
            "vehicleType": "BLS",
            "hospitalId": hospital_id,
            "hospitalName": "Mission Hospital",
            "assignedDriverId": "DRV-002",
            "pairedDeviceId": "TAB-002",
            "pairingStatus": "paired",
            "updatedAt": now
        }},
        upsert=True
    )

    await db.ambulances.update_one(
        {"$or": [{"id": "AMB-0111"}, {"ambulanceId": "AMB-0111"}]},
        {"$set": {
            "id": "AMB-0111",
            "ambulanceId": "AMB-0111",
            "vehicleNumber": "KA-09-EM-111",
            "vehicleType": "ALS",
            "hospitalId": hospital_id,
            "hospitalName": "Mission Hospital",
            "assignedDriverId": "DRV-0111",
            "pairedDeviceId": "TAB-P9KO1G",
            "pairingStatus": "paired",
            "updatedAt": now
        }},
        upsert=True
    )

    # Seed Drivers: DRV-001, DRV-002, DRV-0111
    drv001 = {
        "name": "Ramesh Kumar (Ambulance Driver)",
        "email": "driver@greencorridor.com",
        "username": "driver",
        "driverId": "DRV-001",
        "id": "DRV-001",
        "ambulanceId": "AMB-001",
        "assignedAmbulanceId": "AMB-001",
        "ambulanceNumber": "KA-09-EM-108",
        "role": "driver",
        "status": "ACTIVE",
        "hospitalId": hospital_id,
        "password_hash": pw_hash,
        "pin_hash": hash_password("123456"),
        "pin_failed_attempts": 0,
        "pin_locked_until": None,
        "updatedAt": now
    }
    await db.drivers.update_one({"driverId": "DRV-001"}, {"$set": drv001, "$unset": {"password": ""}}, upsert=True)
    await db.users.update_one({"driverId": "DRV-001"}, {"$set": drv001, "$unset": {"password": ""}}, upsert=True)

    drv002 = {
        "name": "Suresh Gowda",
        "email": "suresh@greencorridor.com",
        "username": "driver2",
        "driverId": "DRV-002",
        "id": "DRV-002",
        "ambulanceId": "AMB-002",
        "assignedAmbulanceId": "AMB-002",
        "ambulanceNumber": "KA-09-EM-109",
        "role": "driver",
        "status": "ACTIVE",
        "hospitalId": hospital_id,
        "password_hash": pw_hash,
        "pin_hash": hash_password("654321"),
        "pin_failed_attempts": 0,
        "pin_locked_until": None,
        "updatedAt": now
    }
    await db.drivers.update_one({"driverId": "DRV-002"}, {"$set": drv002, "$unset": {"password": ""}}, upsert=True)
    await db.users.update_one({"driverId": "DRV-002"}, {"$set": drv002, "$unset": {"password": ""}}, upsert=True)

    drv111 = {
        "name": "Jasim Hussain K",
        "email": "jasimhussain124@gmail.com",
        "username": "drv_0111",
        "driverId": "DRV-0111",
        "id": "DRV-0111",
        "ambulanceId": "AMB-0111",
        "assignedAmbulanceId": "AMB-0111",
        "ambulanceNumber": "KA-09-EM-111",
        "role": "driver",
        "status": "ACTIVE",
        "hospitalId": hospital_id,
        "password_hash": pw_hash,
        "compat_password_hash": compat_pw_hash,
        "pin_hash": hash_password("111111"),
        "pin_failed_attempts": 0,
        "pin_locked_until": None,
        "updatedAt": now
    }
    await db.drivers.update_one({"driverId": "DRV-0111"}, {"$set": drv111, "$unset": {"password": ""}}, upsert=True)
    await db.users.update_one({"driverId": "DRV-0111"}, {"$set": drv111, "$unset": {"password": ""}}, upsert=True)

    # Seed Inactive Driver for testing F3
    drv_inactive = {
        "name": "Inactive Pilot",
        "email": "inactive@greencorridor.com",
        "username": "DRV-INACTIVE",
        "driverId": "DRV-INACTIVE",
        "id": "DRV-INACTIVE",
        "role": "driver",
        "status": "PENDING",
        "hospitalId": hospital_id,
        "password_hash": pw_hash,
        "updatedAt": now
    }
    await db.drivers.update_one({"driverId": "DRV-INACTIVE"}, {"$set": drv_inactive, "$unset": {"password": ""}}, upsert=True)
    await db.users.update_one({"driverId": "DRV-INACTIVE"}, {"$set": drv_inactive, "$unset": {"password": ""}}, upsert=True)

    # Seed Medical Officer
    mo_doc = {
        "name": "Dr. Duty Medical Officer",
        "email": "doctor@greencorridor.com",
        "username": "medical_officer",
        "role": "medical-officer",
        "status": "ACTIVE",
        "hospitalId": hospital_id,
        "hospitalName": "Mission Hospital",
        "password_hash": pw_hash,
        "phone": "+91 83104 39565",
        "updatedAt": now
    }
    await db.medical_officers.update_one({"username": "medical_officer"}, {"$set": mo_doc, "$unset": {"password": ""}}, upsert=True)
    await db.users.update_one({"username": "medical_officer"}, {"$set": mo_doc, "$unset": {"password": ""}}, upsert=True)

    # Seed Admin
    admin_doc = {
        "name": "System Administrator",
        "email": "admin@greencorridor.com",
        "username": "admin",
        "role": "admin",
        "status": "ACTIVE",
        "password_hash": pw_hash,
        "updatedAt": now
    }
    await db.admins.update_one({"username": "admin"}, {"$set": admin_doc, "$unset": {"password": ""}}, upsert=True)
    await db.users.update_one({"username": "admin"}, {"$set": admin_doc, "$unset": {"password": ""}}, upsert=True)

    # Seed TMC Operator
    tmc_doc = {
        "name": "TMC Control Operator",
        "email": "operator@greencorridor.com",
        "username": "tmc_operator",
        "role": "tmc-operator",
        "status": "ACTIVE",
        "password_hash": pw_hash,
        "updatedAt": now
    }
    await db.tmc_users.update_one({"username": "tmc_operator"}, {"$set": tmc_doc, "$unset": {"password": ""}}, upsert=True)
    await db.users.update_one({"username": "tmc_operator"}, {"$set": tmc_doc, "$unset": {"password": ""}}, upsert=True)

    yield


@pytest.fixture(autouse=True)
def reset_rate_limit():
    """Clear in-memory login attempts counter before each test to prevent HTTP 429 in test runs."""
    auth_routes._login_attempts.clear()
    yield
    auth_routes._login_attempts.clear()


@pytest.fixture
async def client():
    """In-process HTTP client using FastAPI ASGITransport."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


@pytest.fixture
async def test_cleanup():
    """Fixture collecting temporary DB entities to remove on teardown."""
    created_users = []
    created_ambulances = []
    created_trips = []

    def register(user_id=None, ambulance_id=None, trip_id=None):
        if user_id:
            created_users.append(user_id)
        if ambulance_id:
            created_ambulances.append(ambulance_id)
        if trip_id:
            created_trips.append(trip_id)

    yield register

    if created_users:
        for uid in created_users:
            await db.users.delete_many({"$or": [{"_id": uid}, {"driverId": uid}, {"username": uid}]})
            await db.drivers.delete_many({"$or": [{"_id": uid}, {"driverId": uid}, {"username": uid}]})
    if created_ambulances:
        for aid in created_ambulances:
            await db.ambulances.delete_many({"$or": [{"_id": aid}, {"id": aid}, {"ambulanceId": aid}]})
    if created_trips:
        from bson import ObjectId

        for tid in created_trips:
            or_clauses = [{"_id": tid}, {"id": tid}]
            try:
                or_clauses.append({"_id": ObjectId(tid)})
            except Exception:
                pass
            await db.trips.delete_many({"$or": or_clauses})
            await db.trip_locations.delete_many({"$or": [{"tripId": tid}, {"tripId": str(tid)}]})
