# -*- coding: utf-8 -*-
"""Milestone 1 Test Suite: Backend Authentication & Authorization Engine.

Validates Features F1 through F7:
- F1: Valid Driver Authentication (DRV-0111 and DRV-001 with Test@1234, backward compat for Jasim@7867)
- F2: Case-Insensitive Lookup (query drivers/users by case-insensitive email, username, driverId, and id)
- F3: Non-Generic Differentiated Error Messages
- F4: Strict Driver-Ambulance Authorization (rejection with HTTP 403 Forbidden without silent fallback)
- F5: Device Registration Fix (replace undefined decode_token with decode_jwt_token)
- F6: Plaintext Password Elimination (no plaintext password persistence in DB)
- F7: Backend Hardcoded Fallback Removal (dynamic hospital and ambulance resolution)
"""

import pytest
from httpx import AsyncClient, ASGITransport
from datetime import datetime
from bson import ObjectId

from app.main import app
from app.database.mongodb import db
from app.utils.security import hash_password, verify_password, create_token
from app.auth.auth_service import login, check_driver_ambulance_authorization, _find_user_by_identifier


@pytest.fixture(autouse=True)
async def ensure_test_fixtures():
    """Ensure sample drivers, ambulances, and hospital exist in DB for testing."""
    now = datetime.utcnow()
    pw_hash = hash_password("Test@1234")

    # 1. Hospital
    hosp = await db.hospitals.find_one({"registrationNumber": "HOSP-2026-001"})
    if not hosp:
        res = await db.hospitals.insert_one({
            "name": "Mission Hospital",
            "registrationNumber": "HOSP-2026-001",
            "status": "VERIFIED",
            "createdAt": now.isoformat()
        })
        hospital_id = str(res.inserted_id)
    else:
        hospital_id = str(hosp["_id"])

    # 2. Ambulances
    # AMB-001 (Assigned to DRV-001)
    await db.ambulances.update_one(
        {"$or": [{"id": "AMB-001"}, {"ambulanceId": "AMB-001"}]},
        {"$set": {
            "id": "AMB-001",
            "ambulanceId": "AMB-001",
            "vehicleNumber": "KA-09-EM-108",
            "hospitalId": hospital_id,
            "hospitalName": "Mission Hospital",
            "assignedDriverId": "DRV-001",
            "pairedDeviceId": "TAB-AMB001",
            "pairingStatus": "paired",
            "updatedAt": now
        }},
        upsert=True
    )

    # AMB-002 (Assigned to DRV-002)
    await db.ambulances.update_one(
        {"$or": [{"id": "AMB-002"}, {"ambulanceId": "AMB-002"}]},
        {"$set": {
            "id": "AMB-002",
            "ambulanceId": "AMB-002",
            "vehicleNumber": "KA-09-EM-109",
            "hospitalId": hospital_id,
            "hospitalName": "Mission Hospital",
            "assignedDriverId": "DRV-002",
            "pairedDeviceId": None,
            "pairingStatus": "unpaired",
            "updatedAt": now
        }},
        upsert=True
    )

    # AMB-0111 (Assigned to DRV-0111)
    await db.ambulances.update_one(
        {"$or": [{"id": "AMB-0111"}, {"ambulanceId": "AMB-0111"}]},
        {"$set": {
            "id": "AMB-0111",
            "ambulanceId": "AMB-0111",
            "vehicleNumber": "KA-09-EM-111",
            "hospitalId": hospital_id,
            "hospitalName": "Mission Hospital",
            "assignedDriverId": "DRV-0111",
            "pairedDeviceId": "TAB-P9KO1G",
            "pairingStatus": "paired",
            "updatedAt": now
        }},
        upsert=True
    )

    # 3. Drivers
    # DRV-001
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
        "legacy_password_hash": hash_password("Jasim@7867"),
        "pin_hash": hash_password("123456"),
        "updatedAt": now
    }
    await db.drivers.update_one({"driverId": "DRV-001"}, {"$set": drv001, "$unset": {"password": ""}}, upsert=True)
    await db.users.update_one({"driverId": "DRV-001"}, {"$set": drv001, "$unset": {"password": ""}}, upsert=True)

    # DRV-0111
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
        "legacy_password_hash": hash_password("Jasim@7867"),
        "pin_hash": hash_password("654321"),
        "updatedAt": now
    }
    await db.drivers.update_one({"driverId": "DRV-0111"}, {"$set": drv111, "$unset": {"password": ""}}, upsert=True)
    await db.users.update_one({"driverId": "DRV-0111"}, {"$set": drv111, "$unset": {"password": ""}}, upsert=True)

    yield


# ── F1: Valid Driver Authentication Tests ────────────────────────────────────

@pytest.mark.asyncio
async def test_f1_valid_driver_authentication_drv001():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV-001",
            "password": "Test@1234",
            "role": "driver"
        })
        assert resp.status_code == 200
        data = resp.json()
        assert "token" in data
        assert data["user"]["driverId"] == "DRV-001"
        assert data["user"]["role"] == "driver"


@pytest.mark.asyncio
async def test_f1_valid_driver_authentication_drv0111():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV-0111",
            "password": "Test@1234",
            "role": "driver"
        })
        assert resp.status_code == 200
        data = resp.json()
        assert "token" in data
        assert data["user"]["driverId"] == "DRV-0111"
        assert data["user"]["role"] == "driver"


@pytest.mark.asyncio
async def test_f1_backward_compat_legacy_password_drv0111():
    """Verify legacy Jasim@7867 credentials successfully authenticate for DRV-0111 via cryptographic verification."""
    legacy_hash = hash_password("Jasim@7867")
    await db.drivers.update_one({"driverId": "DRV-0111"}, {"$set": {"password_hash": legacy_hash}, "$unset": {"compat_password_hash": "", "legacy_password_hash": ""}})
    await db.users.update_one({"driverId": "DRV-0111"}, {"$set": {"password_hash": legacy_hash}, "$unset": {"compat_password_hash": "", "legacy_password_hash": ""}})

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV-0111",
            "password": "Jasim@7867",
            "role": "driver"
        })
        assert resp.status_code == 200
        data = resp.json()
        assert "token" in data
        assert data["user"]["driverId"] == "DRV-0111"


@pytest.mark.asyncio
async def test_f1_legacy_hash_migration_to_test1234():
    """Verify that an account with legacy Jasim@7867 hash upgrades its hash when logging in with Test@1234."""
    legacy_hash = hash_password("Jasim@7867")
    await db.drivers.update_one({"driverId": "DRV-0111"}, {"$set": {"password_hash": legacy_hash}, "$unset": {"compat_password_hash": "", "legacy_password_hash": ""}})
    await db.users.update_one({"driverId": "DRV-0111"}, {"$set": {"password_hash": legacy_hash}, "$unset": {"compat_password_hash": "", "legacy_password_hash": ""}})

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        # Logging in with Test@1234 triggers cryptographic migration
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV-0111",
            "password": "Test@1234",
            "role": "driver"
        })
        assert resp.status_code == 200
        assert "token" in resp.json()

        # Stored hash in DB must now match Test@1234
        doc = await db.drivers.find_one({"driverId": "DRV-0111"})
        assert verify_password("Test@1234", doc["password_hash"]) is True

        # Subsequent login with legacy password Jasim@7867 must now be rejected
        resp_old = await ac.post("/api/auth/login", json={
            "username": "DRV-0111",
            "password": "Jasim@7867",
            "role": "driver"
        })
        assert resp_old.status_code == 401


@pytest.mark.asyncio
async def test_f1_drv001_cannot_login_with_jasim7867():
    """Verify DRV-001 (seeded with Test@1234) cannot log in with Jasim@7867 and receives HTTP 401."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV-001",
            "password": "Jasim@7867",
            "role": "driver"
        })
        assert resp.status_code == 401
        assert "incorrect password" in resp.json()["detail"].lower()


# ── F2: Case-Insensitive Lookup Tests ────────────────────────────────────────

@pytest.mark.asyncio
async def test_f2_case_insensitive_driver_id_lowercase():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "drv-001",
            "password": "Test@1234",
            "role": "driver"
        })
        assert resp.status_code == 200
        assert resp.json()["user"]["driverId"] == "DRV-001"


@pytest.mark.asyncio
async def test_f2_case_insensitive_driver_id_drv0111():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "drv-0111",
            "password": "Test@1234",
            "role": "driver"
        })
        assert resp.status_code == 200
        assert resp.json()["user"]["driverId"] == "DRV-0111"


@pytest.mark.asyncio
async def test_f2_case_insensitive_email():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRIVER@GREENCORRIDOR.COM",
            "password": "Test@1234",
            "role": "driver"
        })
        assert resp.status_code == 200
        assert resp.json()["user"]["driverId"] == "DRV-001"


@pytest.mark.asyncio
async def test_f2_case_insensitive_username():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV_0111",
            "password": "Test@1234",
            "role": "driver"
        })
        assert resp.status_code == 200
        assert resp.json()["user"]["driverId"] == "DRV-0111"


# ── F3: Non-Generic Differentiated Error Messages Tests ───────────────────────

@pytest.mark.asyncio
async def test_f3_error_nonexistent_user():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV-UNKNOWN-9999",
            "password": "Test@1234",
            "role": "driver"
        })
        assert resp.status_code == 401
        assert "Account not found for identifier 'DRV-UNKNOWN-9999'." in resp.json()["detail"]


@pytest.mark.asyncio
async def test_f3_error_incorrect_password():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV-001",
            "password": "WrongPassword999!",
            "role": "driver"
        })
        assert resp.status_code == 401
        assert "Incorrect password. Please verify your credentials." in resp.json()["detail"]


@pytest.mark.asyncio
async def test_f3_error_inactive_account():
    # Setup pending driver
    await db.users.update_one({"driverId": "DRV-PENDING"}, {"$set": {
        "driverId": "DRV-PENDING",
        "username": "drv_pending",
        "email": "pending@greencorridor.com",
        "role": "driver",
        "status": "PENDING",
        "password_hash": hash_password("Test@1234")
    }}, upsert=True)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV-PENDING",
            "password": "Test@1234",
            "role": "driver"
        })
        assert resp.status_code == 403
        assert "Account is PENDING. Please contact the administrator." in resp.json()["detail"]


@pytest.mark.asyncio
async def test_f3_error_role_mismatch():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV-001",
            "password": "Test@1234",
            "role": "admin"  # DRV-001 is a driver, not admin
        })
        assert resp.status_code == 403
        assert "Account 'DRV-001' has role 'driver', not 'admin'." in resp.json()["detail"]


# ── F4: Strict Driver-Ambulance Authorization Tests ──────────────────────────

@pytest.mark.asyncio
async def test_f4_authorization_helper_function():
    drv_user = await db.users.find_one({"driverId": "DRV-001"})

    # Assigned vehicle: AMB-001
    ok, amb, err = await check_driver_ambulance_authorization(drv_user, "AMB-001")
    assert ok is True
    assert err is None
    assert amb["id"] == "AMB-001"

    # Mismatched vehicle: AMB-002
    ok, amb, err = await check_driver_ambulance_authorization(drv_user, "AMB-002")
    assert ok is False
    assert "not authorized to operate ambulance 'KA-09-EM-109'" in err
    assert "Assigned vehicle: 'AMB-001'" in err

    # Non-existent vehicle
    ok, amb, err = await check_driver_ambulance_authorization(drv_user, "AMB-9999")
    assert ok is False
    assert "Ambulance 'AMB-9999' does not exist in the municipal fleet." in err


@pytest.mark.asyncio
async def test_f4_login_rejects_unauthorized_ambulance():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/login", json={
            "username": "DRV-001",
            "password": "Test@1234",
            "role": "driver",
            "ambulanceId": "AMB-002"  # DRV-001 is assigned to AMB-001, not AMB-002
        })
        assert resp.status_code == 403
        detail = resp.json()["detail"]
        assert "not authorized to operate ambulance 'KA-09-EM-109'" in detail
        assert "Assigned vehicle: 'AMB-001'" in detail


@pytest.mark.asyncio
async def test_f4_ambulance_driver_login_rejects_tablet_paired_to_another_ambulance():
    """Tablet TAB-P9KO1G is paired to AMB-0111. Driver DRV-001 (assigned to AMB-001) must be rejected with 403."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/ambulance/driver-login", json={
            "username": "DRV-001",
            "password": "Test@1234",
            "deviceId": "TAB-P9KO1G"
        })
        assert resp.status_code == 403
        detail = resp.json()["detail"]
        assert "not authorized to operate ambulance 'KA-09-EM-111'" in detail

        # Verify tablet pairing was NOT hijacked or modified
        amb111 = await db.ambulances.find_one({"id": "AMB-0111"})
        assert amb111["pairedDeviceId"] == "TAB-P9KO1G"
        assert amb111["pairingStatus"] == "paired"


@pytest.mark.asyncio
async def test_f4_ambulance_driver_login_allows_authorized_driver_on_paired_tablet():
    """Driver DRV-0111 logging in on their paired tablet TAB-P9KO1G succeeds."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/ambulance/driver-login", json={
            "username": "DRV-0111",
            "password": "Test@1234",
            "deviceId": "TAB-P9KO1G"
        })
        assert resp.status_code == 200
        data = resp.json()
        assert data["ambulanceId"] == "AMB-0111"
        assert data["vehicleNumber"] == "KA-09-EM-111"
        assert data["hospitalName"] == "Mission Hospital"
        assert "token" in data


@pytest.mark.asyncio
async def test_f4_ambulance_verify_pin_rejects_unauthorized_ambulance():
    """Driver DRV-001 entering PIN for unauthorized ambulance AMB-002 must receive 403 Forbidden."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/ambulance/verify-pin", json={
            "identifier": "DRV-001",
            "pin": "123456",
            "ambulanceId": "AMB-002"
        })
        assert resp.status_code == 403
        assert "not authorized to operate ambulance 'KA-09-EM-109'" in resp.json()["detail"]


@pytest.mark.asyncio
async def test_f4_ambulance_verify_pin_allows_authorized_ambulance():
    """Driver DRV-001 entering PIN for assigned ambulance AMB-001 succeeds."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/ambulance/verify-pin", json={
            "identifier": "DRV-001",
            "pin": "123456",
            "ambulanceId": "AMB-001"
        })
        assert resp.status_code == 200
        data = resp.json()
        assert data["ambulanceId"] == "AMB-001"
        assert data["vehicleNumber"] == "KA-09-EM-108"


# ── F5: Device Registration Endpoint Fix Tests ───────────────────────────────

@pytest.mark.asyncio
async def test_f5_device_registration_with_valid_jwt():
    """Test register-device endpoint uses decode_jwt_token and completes without NameError."""
    drv = await db.users.find_one({"driverId": "DRV-001"})
    token = create_token({
        "user_id": str(drv["_id"]),
        "role": "driver",
        "email": drv.get("email"),
        "driver_id": "DRV-001",
        "ambulance_id": "AMB-001"
    })
    headers = {"Authorization": f"Bearer {token}"}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post(
            "/api/auth/ambulance/register-device",
            json={
                "deviceId": "NEW-TABLET-001",
                "pairingCode": "TEST01",
                "deviceName": "Driver Tablet 1"
            },
            headers=headers
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["isPaired"] is True
        assert data["ambulanceId"] == "AMB-001"
        assert data["hospitalName"] == "Mission Hospital"


# ── F6: Plaintext Password Elimination Tests ─────────────────────────────────

@pytest.mark.asyncio
async def test_f6_no_plaintext_passwords_in_db():
    u_count = await db.users.count_documents({"password": {"$exists": True, "$ne": None}})
    d_count = await db.drivers.count_documents({"password": {"$exists": True, "$ne": None}})
    assert u_count == 0, f"Found {u_count} plaintext passwords in db.users"
    assert d_count == 0, f"Found {d_count} plaintext passwords in db.drivers"


# ── F7: Dynamic Hospital & Ambulance Resolution (No Hardcoded Fallbacks) ───────

@pytest.mark.asyncio
async def test_f7_dynamic_hospital_resolution_device_status():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.get("/api/auth/ambulance/device-status", params={"deviceId": "TAB-P9KO1G"})
        assert resp.status_code == 200
        data = resp.json()
        assert data["isPaired"] is True
        assert data["ambulanceId"] == "AMB-0111"
        assert data["vehicleNumber"] == "KA-09-EM-111"
        # Must resolve dynamically to Mission Hospital, never "Apex Trauma Center"
        assert data["hospitalName"] == "Mission Hospital"
        assert data["hospitalName"] != "Apex Trauma Center"


# ── Remediation Tests: Unauthenticated PIN Overwrite & Silent Tablet Pairing ───

@pytest.mark.asyncio
async def test_remediation_ambulance_setup_pin_unauthenticated_rejected():
    """Unauthenticated client providing only identifier and PIN is rejected with HTTP 401."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/ambulance/setup-pin", json={
            "identifier": "DRV-001",
            "pin": "999999"
        })
        assert resp.status_code == 401
        assert "authentication required" in resp.json()["detail"].lower()


@pytest.mark.asyncio
async def test_remediation_ambulance_setup_pin_with_valid_password():
    """Client providing valid driver password can set up PIN even without token."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/ambulance/setup-pin", json={
            "identifier": "DRV-001",
            "password": "Test@1234",
            "pin": "123456"
        })
        assert resp.status_code == 200
        assert resp.json()["success"] is True


@pytest.mark.asyncio
async def test_remediation_ambulance_setup_pin_with_invalid_password_rejected():
    """Client providing invalid driver password cannot set up PIN (HTTP 401)."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/ambulance/setup-pin", json={
            "identifier": "DRV-001",
            "password": "WrongPassword999!",
            "pin": "123456"
        })
        assert resp.status_code == 401
        assert "incorrect password" in resp.json()["detail"].lower()


@pytest.mark.asyncio
async def test_remediation_ambulance_driver_login_unpaired_tablet_rejected():
    """Driver logging in with un-paired deviceId must be rejected with HTTP 400 instructing pairing."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/auth/ambulance/driver-login", json={
            "username": "DRV-001",
            "password": "Test@1234",
            "deviceId": "TAB-UNPAIRED-ROGUE"
        })
        assert resp.status_code == 400
        assert "not paired" in resp.json()["detail"].lower()

        # Verify no ambulance was silently paired to TAB-UNPAIRED-ROGUE
        amb = await db.ambulances.find_one({"pairedDeviceId": "TAB-UNPAIRED-ROGUE"})
        assert amb is None

