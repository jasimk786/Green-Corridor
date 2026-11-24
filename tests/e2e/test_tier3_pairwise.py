# -*- coding: utf-8 -*-
"""Tier 3: Cross-Feature Combinations E2E Tests (15 Pairwise Interaction Tests).

Validates multi-feature interactions and integration boundaries:
- T3.01: Device Pairing (F8) + Case-Insensitive Driver Auth (F2)
- T3.02: Driver Auth (F1) + Strict Vehicle Authorization (F4)
- T3.03: Strict Authorization (F4) + Non-Generic Error Messages (F3)
- T3.04: Device Registration Fix (F5) + Token Invalidation on Logout (F13)
- T3.05: Plaintext Password Elimination (F6) + Valid Authentication (F1)
- T3.06: Dynamic Fallback Removal (F7) + HUD Display (F11)
- T3.07: Registered Device Navigation (F9) + PIN Unlock (F14)
- T3.08: DriverDashboard Handoff (F10) + Active Trip Preservation (F15)
- T3.09: PIN Lockout (F14) + Logout (F13)
- T3.10: Unauthorized Pairing Handling (F12) + Vehicle Stealing Prevention (F4)
- T3.11: Case-Insensitive Lookup (F2) + PIN Reset (F14)
- T3.12: Active Trip Preservation (F15) + Complete Logout (F13)
- T3.13: Fallback Removal (F7) + Device Status Query (F8)
- T3.14: DriverDashboard Handoff (F10) + PIN Setup on First Launch (F14)
- T3.15: Non-Generic Errors (F3) + Rate Limiting Enforcement (F1)
"""

import pytest
from httpx import AsyncClient
from datetime import datetime, timedelta
from bson import ObjectId

from app.database.mongodb import db
from app.utils.security import hash_password, create_token
from tests.e2e.helpers import (
    unique_id,
    auth_header,
    get_driver_token,
    get_mo_token,
    make_mo_driver_payload
)


@pytest.mark.asyncio
async def test_t3_01_pairing_and_case_insensitive_driver_auth(client: AsyncClient):
    """T3.01: Pairing code matched case-insensitively, followed by case-insensitive driver auth."""
    amb_id = "AMB-001"
    dev_id = unique_id("TAB-PW-01")

    # 1. Generate code for AMB-001 and pair using lowercase code
    code_resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": amb_id})
    assert code_resp.status_code == 200
    code = code_resp.json()["pairingCode"].lower()

    pair_resp = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": code,
        "deviceId": dev_id,
        "deviceName": "Pairwise Tablet 1"
    })
    assert pair_resp.status_code == 200
    assert pair_resp.json()["success"] is True

    # 2. Driver logs in with uppercase identifier 'DRIVER'
    login_resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRIVER",
        "password": "Test@1234",
        "deviceId": dev_id
    })
    assert login_resp.status_code == 200
    data = login_resp.json()
    assert data["ambulanceId"] == "AMB-001"
    assert data["user"]["driverId"] == "DRV-001"


@pytest.mark.asyncio
async def test_t3_02_driver_auth_and_strict_vehicle_authorization(client: AsyncClient):
    """T3.02: Driver DRV-001 succeeds on assigned AMB-001, but is rejected on AMB-002."""
    # 1. Allowed on AMB-001
    r_ok = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "ambulanceId": "AMB-001",
        "deviceId": "TAB-001"
    })
    assert r_ok.status_code == 200
    assert r_ok.json()["ambulanceId"] == "AMB-001"

    # 2. Denied on AMB-002
    r_deny = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "ambulanceId": "AMB-002",
        "deviceId": "TAB-001"
    })
    assert r_deny.status_code == 403


@pytest.mark.asyncio
async def test_t3_03_strict_authorization_and_non_generic_errors(client: AsyncClient):
    """T3.03: Unauthorized driver returns specific 403 detail rather than generic 401."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "ambulanceId": "AMB-002",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 403
    detail = resp.json().get("detail", "")
    assert "AMB-002" in detail and ("not authorized" in detail.lower() or "cannot operate" in detail.lower() or "unassigned" in detail.lower())


@pytest.mark.asyncio
async def test_t3_04_device_registration_and_logout_invalidation(client: AsyncClient):
    """T3.04: Driver registers device with JWT, logs out, and cookie is invalidated."""
    login_resp = await client.post("/api/auth/login", json={"username": "DRV-001", "password": "Test@1234"})
    assert login_resp.status_code == 200
    cookies = login_resp.cookies

    # Register device with cookie
    dev_id = unique_id("TAB-PW-04")
    reg_resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": dev_id, "pairingCode": "REG"},
        cookies=cookies
    )
    assert reg_resp.status_code == 200

    # Logout
    logout_resp = await client.post("/api/auth/logout", cookies=cookies)
    assert logout_resp.status_code == 200

    # Protected me endpoint without session returns 401
    me_resp = await client.get("/api/auth/me")
    assert me_resp.status_code == 401


@pytest.mark.asyncio
async def test_t3_05_plaintext_password_elimination_and_valid_auth(client: AsyncClient, test_cleanup):
    """T3.05: MO creates driver; DB stores no plaintext; driver logs in with hashed password."""
    mo_token = await get_mo_token(client)
    driver_id = unique_id("DRV-PW05")
    test_cleanup(user_id=driver_id)
    raw_password = "SecurePairwisePass@2026"

    # Register driver
    payload = make_mo_driver_payload(driver_id, password=raw_password)
    reg_resp = await client.post(
        "/api/medical-officer/register-driver",
        json=payload,
        headers=auth_header(mo_token)
    )
    assert reg_resp.status_code == 200

    # Inspect MongoDB: no plaintext
    u = await db.users.find_one({"driverId": driver_id})
    assert u.get("password") is None
    assert "password_hash" in u

    # Authenticate with credentials
    login_resp = await client.post("/api/auth/login", json={
        "username": driver_id,
        "password": raw_password
    })
    assert login_resp.status_code == 200
    assert "token" in login_resp.json()


@pytest.mark.asyncio
async def test_t3_06_dynamic_fallback_removal_and_hud_display(client: AsyncClient, test_cleanup):
    """T3.06: Custom ambulance displays dynamic hospital and vehicle without AMB-0111/Apex fallback."""
    amb_id = unique_id("AMB-DISTRICT")
    dev_id = unique_id("TAB-DISTRICT")
    uid = unique_id("DRV-DISTRICT")
    test_cleanup(ambulance_id=amb_id, user_id=uid)

    pw_hash = hash_password("Test@1234")
    await db.ambulances.insert_one({
        "id": amb_id, "ambulanceId": amb_id, "vehicleNumber": "KA-09-EM-888",
        "hospitalName": "District General Hospital", "pairedDeviceId": dev_id, "pairingStatus": "paired",
        "assignedDriverId": uid
    })
    await db.drivers.insert_one({
        "driverId": uid, "username": uid, "name": "District Pilot",
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": amb_id,
        "password_hash": pw_hash
    })
    await db.users.insert_one({
        "driverId": uid, "username": uid, "name": "District Pilot",
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": amb_id,
        "password_hash": pw_hash
    })

    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": uid, "password": "Test@1234", "deviceId": dev_id
    })
    assert resp.status_code == 200
    data = resp.json()
    assert data["vehicleNumber"] == "KA-09-EM-888"
    assert data["hospitalName"] == "District General Hospital"
    assert data["ambulanceId"] != "AMB-0111"
    assert data["hospitalName"] != "Apex Trauma Center"


@pytest.mark.asyncio
async def test_t3_07_registered_device_navigation_and_pin_unlock(client: AsyncClient):
    """T3.07: Paired tablet navigates to PIN status (hasPin: True) and unlocks with 6-digit PIN."""
    # 1. Check PIN status
    status_resp = await client.get("/api/auth/ambulance/pin-status?identifier=DRV-001")
    assert status_resp.status_code == 200
    assert status_resp.json()["hasPin"] is True

    # 2. Enter PIN to unlock
    unlock_resp = await client.post("/api/auth/ambulance/verify-pin", json={
        "pin": "123456",
        "identifier": "DRV-001",
        "ambulanceId": "AMB-001"
    })
    assert unlock_resp.status_code == 200
    assert "token" in unlock_resp.json()
    assert "PIN verified successfully" in unlock_resp.json()["message"]


@pytest.mark.asyncio
async def test_t3_08_driver_dashboard_handoff_and_active_trip_preservation(client: AsyncClient, test_cleanup):
    """T3.08: Driver starts trip, navigates to tablet via handoff, and trip remains ACTIVE."""
    token = await get_driver_token(client, "DRV-001")
    start_resp = await client.post(
        "/api/trip/start",
        json={
            "hospitalId": "HOSP-2026-001",
            "latitude": 12.3150,
            "longitude": 76.6500,
            "ambulanceNumber": "KA-09-EM-108",
            "driverId": "DRV-001"
        },
        headers=auth_header(token)
    )
    assert start_resp.status_code == 200
    trip_id = start_resp.json().get("id") or str(start_resp.json().get("_id"))
    test_cleanup(trip_id=trip_id)

    # Handoff auth check
    me_resp = await client.get("/api/auth/me", headers=auth_header(token))
    assert me_resp.status_code == 200

    # Status check confirms trip is ACTIVE
    status_resp = await client.get(f"/api/trip/status/{trip_id}", headers=auth_header(token))
    assert status_resp.status_code == 200
    assert status_resp.json()["status"] == "ACTIVE"


@pytest.mark.asyncio
async def test_t3_09_pin_lockout_and_logout(client: AsyncClient):
    """T3.09: Account locked out by 5 bad PINs retains lockout across logout."""
    await db.users.update_one({"driverId": "DRV-001"}, {"$set": {"pin_failed_attempts": 4, "pin_locked_until": None}})

    # 5th failed attempt locks
    lock_resp = await client.post("/api/auth/ambulance/verify-pin", json={
        "pin": "999999",
        "identifier": "DRV-001",
        "ambulanceId": "AMB-001"
    })
    assert lock_resp.status_code == 423

    # Driver logs out
    await client.post("/api/auth/logout")

    # Next check on pin-status still reports isLocked: True
    pin_status = await client.get("/api/auth/ambulance/pin-status?identifier=DRV-001")
    assert pin_status.status_code == 200
    assert pin_status.json()["isLocked"] is True

    # Cleanup lockout
    await db.users.update_one({"driverId": "DRV-001"}, {"$set": {"pin_failed_attempts": 0, "pin_locked_until": None}})


@pytest.mark.asyncio
async def test_t3_10_unauthorized_pairing_handling_and_vehicle_stealing_prevention(client: AsyncClient):
    """T3.10: Rogue driver rejected on another ambulance tablet; MongoDB pairing unmodified."""
    amb_before = await db.ambulances.find_one({"id": "AMB-002"})
    assert amb_before["pairedDeviceId"] == "TAB-002"

    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "deviceId": "TAB-002"
    })
    assert resp.status_code == 403

    amb_after = await db.ambulances.find_one({"id": "AMB-002"})
    assert amb_after["pairedDeviceId"] == "TAB-002"


@pytest.mark.asyncio
async def test_t3_11_case_insensitive_lookup_and_pin_reset(client: AsyncClient):
    """T3.11: Driver resets PIN using uppercase email identifier."""
    resp = await client.post("/api/auth/ambulance/reset-pin", json={
        "identifier": "DRIVER@GREENCORRIDOR.COM",
        "password": "Test@1234",
        "newPin": "123456"
    })
    assert resp.status_code == 200
    assert resp.json()["message"] == "PIN reset successfully. Ambulance unlocked."


@pytest.mark.asyncio
async def test_t3_12_active_trip_preservation_and_complete_logout(client: AsyncClient, test_cleanup):
    """T3.12: Active trip in MongoDB survives complete driver logout."""
    trip_oid = ObjectId()
    test_cleanup(trip_id=str(trip_oid))
    await db.trips.insert_one({
        "_id": trip_oid, "id": str(trip_oid), "status": "ACTIVE",
        "ambulanceNumber": "KA-09-EM-108", "emergencyActive": True,
        "createdAt": datetime.utcnow()
    })

    token = await get_driver_token(client, "DRV-001")
    await client.post("/api/auth/logout", headers=auth_header(token))

    trip = await db.trips.find_one({"_id": trip_oid})
    assert trip["status"] == "ACTIVE"


@pytest.mark.asyncio
async def test_t3_13_fallback_removal_and_device_status_query(client: AsyncClient):
    """T3.13: Querying unassigned tablet returns isPaired: False and no fallback hospital/ambulance."""
    resp = await client.get("/api/auth/ambulance/device-status?deviceId=UNPAIRED-PW-13")
    assert resp.status_code == 200
    data = resp.json()
    assert data["isPaired"] is False
    assert data.get("ambulanceId") is None
    assert data.get("hospitalName") is None


@pytest.mark.asyncio
async def test_t3_14_driver_dashboard_handoff_and_pin_setup(client: AsyncClient, test_cleanup):
    """T3.14: New driver with no PIN navigates to tablet and sets up 6-digit PIN."""
    uid = unique_id("DRV-NOPIN")
    test_cleanup(user_id=uid)
    pw_hash = hash_password("Test@1234")
    await db.drivers.insert_one({
        "driverId": uid, "username": uid, "name": "No Pin Pilot",
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-001",
        "password_hash": pw_hash, "pin_hash": None, "createdAt": datetime.utcnow()
    })
    await db.users.insert_one({
        "driverId": uid, "username": uid, "name": "No Pin Pilot",
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-001",
        "password_hash": pw_hash, "pin_hash": None, "createdAt": datetime.utcnow()
    })

    token = await get_driver_token(client, uid)

    # Initial check: hasPin is False
    st1 = await client.get(f"/api/auth/ambulance/pin-status?identifier={uid}")
    assert st1.json()["hasPin"] is False

    # Setup PIN
    setup_resp = await client.post(
        "/api/auth/ambulance/setup-pin",
        json={"pin": "888999", "identifier": uid},
        headers=auth_header(token)
    )
    assert setup_resp.status_code == 200

    # Followup check: hasPin is True
    st2 = await client.get(f"/api/auth/ambulance/pin-status?identifier={uid}")
    assert st2.json()["hasPin"] is True


@pytest.mark.asyncio
async def test_t3_15_non_generic_errors_and_rate_limiting_enforcement(client: AsyncClient):
    """T3.15: Incorrect password returns 401 until rate limit threshold triggers 429."""
    test_ip = "10.0.0.99"
    headers = {"X-Forwarded-For": test_ip}

    for _ in range(15):
        resp = await client.post("/api/auth/login", json={
            "username": "DRV-001",
            "password": "WrongPassword!"
        }, headers=headers)
        assert resp.status_code == 401
        assert "Incorrect password" in resp.json().get("detail", "")

    # 16th attempt returns 429
    r16 = await client.post("/api/auth/login", json={
        "username": "DRV-001",
        "password": "WrongPassword!"
    }, headers=headers)
    assert r16.status_code == 429
    assert "Too many login attempts" in r16.json().get("detail", "")
