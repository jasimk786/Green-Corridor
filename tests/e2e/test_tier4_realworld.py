# -*- coding: utf-8 -*-
"""Tier 4: Real-World Application Workload Scenarios (8 Comprehensive End-to-End Workflows).

Validates end-to-end multi-step application scenarios representing authentic
operational lifecycles in the Green Corridor Smart Ambulance Management System:
- Scenario 1: Municipal Emergency Trip Dispatch & Navigation Handoff
- Scenario 2: Driver Shift Changeover on In-Vehicle Tablet
- Scenario 3: Adversarial Tablet Hijack & Unauthorized Assignment Rejection
- Scenario 4: First-Time Vehicle Commissioning & Pairing
- Scenario 5: Interrupted Emergency Trip with Mid-Trip Logout
- Scenario 6: Case-Insensitive Credential Roaming Across Devices
- Scenario 7: Medical Officer Driver Provisioning to Tablet Login
- Scenario 8: Multi-Device Concurrent Operation & Isolation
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
    get_admin_token,
    make_mo_driver_payload
)


@pytest.mark.asyncio
async def test_t4_scenario_1_emergency_dispatch_and_navigation_handoff(client: AsyncClient, test_cleanup):
    """Scenario 1: Full lifecycle: ambulance registration, pairing, driver auth, trip start, location updates, and trip end."""
    mo_token = await get_mo_token(client)
    amb_id = unique_id("AMB-SC1")
    dev_id = unique_id("TAB-SC1")
    test_cleanup(ambulance_id=amb_id)

    # 1. MO registers new ambulance and assigns DRV-001
    await db.ambulances.insert_one({
        "id": amb_id,
        "ambulanceId": amb_id,
        "vehicleNumber": "KA-09-EM-911",
        "hospitalName": "Mission Hospital",
        "assignedDriverId": "DRV-001",
        "pairingStatus": "unpaired",
        "createdAt": datetime.utcnow()
    })
    # Temporarily assign DRV-001 to this unit
    await db.drivers.update_one({"driverId": "DRV-001"}, {"$set": {"assignedAmbulanceId": amb_id}})

    # 2. Fleet generates pairing code
    code_resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": amb_id})
    assert code_resp.status_code == 200
    pairing_code = code_resp.json()["pairingCode"]

    # 3. Tablet boots and pairs
    pair_resp = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": pairing_code,
        "deviceId": dev_id,
        "deviceName": "Cockpit Tablet SC1"
    })
    assert pair_resp.status_code == 200
    assert pair_resp.json()["success"] is True

    # 4. Driver authenticates on vehicle tablet
    driver_login_resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "deviceId": dev_id,
        "ambulanceId": amb_id
    })
    assert driver_login_resp.status_code == 200
    session_token = driver_login_resp.json()["token"]

    # 5. Driver initiates emergency trip from Driver Dashboard
    trip_start_resp = await client.post(
        "/api/trip/start",
        json={
            "hospitalId": "HOSP-2026-001",
            "hospitalName": "Mission Hospital",
            "latitude": 12.3150,
            "longitude": 76.6500,
            "ambulanceNumber": "KA-09-EM-911",
            "driverId": "DRV-001"
        },
        headers=auth_header(session_token)
    )
    assert trip_start_resp.status_code == 200
    trip_id = trip_start_resp.json().get("id") or str(trip_start_resp.json().get("_id"))
    test_cleanup(trip_id=trip_id)

    # 6. Handoff check to vehicle tablet
    handoff_check = await client.get("/api/auth/me", headers=auth_header(session_token))
    assert handoff_check.status_code == 200
    assert handoff_check.json()["driverId"] == "DRV-001"

    # 7. Ambulance navigates through corridor (telemetry pings)
    loc_resp = await client.post(
        "/api/trip/location-update",
        json={
            "tripId": trip_id,
            "latitude": 12.3160,
            "longitude": 76.6510,
            "speedKmh": 52
        },
        headers=auth_header(session_token)
    )
    assert loc_resp.status_code == 200

    # 8. Trip arrives at hospital; driver completes trip
    end_resp = await client.post(
        "/api/trip/end",
        json={"tripId": trip_id},
        headers=auth_header(session_token)
    )
    assert end_resp.status_code == 200
    assert end_resp.json()["status"] == "COMPLETED"

    # Revert driver assignment
    await db.drivers.update_one({"driverId": "DRV-001"}, {"$set": {"assignedAmbulanceId": "AMB-001"}})


@pytest.mark.asyncio
async def test_t4_scenario_2_driver_shift_changeover_on_tablet(client: AsyncClient, test_cleanup):
    """Scenario 2: Driver 1 completes shift, logs out; Driver 2 logs in on same tablet with tablet pairing intact."""
    # Create relief driver assigned to AMB-001
    d2_id = unique_id("DRV-SHIFT2")
    test_cleanup(user_id=d2_id)
    pw_hash = hash_password("Test@1234")
    await db.drivers.insert_one({
        "driverId": d2_id, "username": d2_id, "name": "Relief Pilot",
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-001",
        "password_hash": pw_hash, "pin_hash": hash_password("654321")
    })
    await db.users.insert_one({
        "driverId": d2_id, "username": d2_id, "name": "Relief Pilot",
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-001",
        "password_hash": pw_hash, "pin_hash": hash_password("654321")
    })

    # 1. Driver 1 logged in on TAB-001
    d1_login = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001", "password": "Test@1234", "deviceId": "TAB-001"
    })
    assert d1_login.status_code == 200
    d1_token = d1_login.json()["token"]

    # 2. Driver 1 completes shift and logs out
    logout_resp = await client.post("/api/auth/logout", headers=auth_header(d1_token))
    assert logout_resp.status_code == 200

    # Tablet device pairing is retained
    tab_status = await client.get("/api/auth/ambulance/device-status?deviceId=TAB-001")
    assert tab_status.status_code == 200
    assert tab_status.json()["isPaired"] is True
    assert tab_status.json()["vehicleNumber"] == "KA-09-EM-108"

    # 3. Relief Driver 2 arrives and authenticates on the same tablet
    d2_login = await client.post("/api/auth/ambulance/driver-login", json={
        "username": d2_id, "password": "Test@1234", "deviceId": "TAB-001"
    })
    assert d2_login.status_code == 200
    assert d2_login.json()["user"]["name"] == "Relief Pilot"
    assert d2_login.json()["vehicleNumber"] == "KA-09-EM-108"


@pytest.mark.asyncio
async def test_t4_scenario_3_adversarial_tablet_hijack_rejection(client: AsyncClient, test_cleanup):
    """Scenario 3: Rogue driver fails to hijack paired tablet; legitimate driver logs in successfully."""
    rogue_id = unique_id("DRV-ROGUE")
    test_cleanup(user_id=rogue_id)
    pw_hash = hash_password("Test@1234")

    # Rogue driver assigned to AMB-002
    await db.drivers.insert_one({
        "driverId": rogue_id, "username": rogue_id, "name": "Rogue Driver",
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-002",
        "password_hash": pw_hash
    })
    await db.users.insert_one({
        "driverId": rogue_id, "username": rogue_id, "name": "Rogue Driver",
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-002",
        "password_hash": pw_hash
    })

    # Rogue tries to log in on TAB-001 (paired to AMB-001)
    hijack_attempt = await client.post("/api/auth/ambulance/driver-login", json={
        "username": rogue_id, "password": "Test@1234", "deviceId": "TAB-001"
    })
    assert hijack_attempt.status_code == 403
    assert "not authorized" in hijack_attempt.json().get("detail", "")

    # Tablet pairing remains bound to AMB-001
    amb1 = await db.ambulances.find_one({"id": "AMB-001"})
    assert amb1["pairedDeviceId"] == "TAB-001"

    # Legitimate driver DRV-001 logs in immediately
    legit_resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001", "password": "Test@1234", "deviceId": "TAB-001"
    })
    assert legit_resp.status_code == 200
    assert legit_resp.json()["ambulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t4_scenario_4_first_time_vehicle_commissioning_and_pairing(client: AsyncClient, test_cleanup):
    """Scenario 4: First-time commissioning: create ambulance, pair tablet, verify dynamic status."""
    amb_id = unique_id("AMB-NEWCOMM")
    dev_id = unique_id("TAB-NEWCOMM")
    test_cleanup(ambulance_id=amb_id)

    # 1. Commission vehicle in database
    await db.ambulances.insert_one({
        "id": amb_id, "ambulanceId": amb_id, "vehicleNumber": "KA-09-EM-700",
        "vehicleType": "ALS", "hospitalName": "Mission Hospital", "pairingStatus": "unpaired"
    })

    # 2. Generate pairing code
    code_resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": amb_id})
    assert code_resp.status_code == 200
    code = code_resp.json()["pairingCode"]

    # 3. Pair tablet
    pair_resp = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": code, "deviceId": dev_id, "deviceName": "New Tablet"
    })
    assert pair_resp.status_code == 200
    assert pair_resp.json()["success"] is True

    # 4. Status reflects paired vehicle
    stat_resp = await client.get(f"/api/auth/ambulance/device-status?deviceId={dev_id}")
    assert stat_resp.status_code == 200
    data = stat_resp.json()
    assert data["isPaired"] is True
    assert data["vehicleNumber"] == "KA-09-EM-700"
    assert data["hospitalName"] == "Mission Hospital"


@pytest.mark.asyncio
async def test_t4_scenario_5_interrupted_emergency_trip_with_mid_trip_logout(client: AsyncClient, test_cleanup):
    """Scenario 5: Active emergency trip continues in background across driver logout and re-login."""
    token1 = await get_driver_token(client, "DRV-001")

    # 1. Start emergency trip
    start_resp = await client.post(
        "/api/trip/start",
        json={
            "hospitalId": "HOSP-2026-001",
            "latitude": 12.3150, "longitude": 76.6500,
            "ambulanceNumber": "KA-09-EM-108", "driverId": "DRV-001"
        },
        headers=auth_header(token1)
    )
    assert start_resp.status_code == 200
    trip_id = start_resp.json().get("id") or str(start_resp.json().get("_id"))
    test_cleanup(trip_id=trip_id)

    # 2. Driver logs out mid-trip
    await client.post("/api/auth/logout", headers=auth_header(token1))

    # 3. Trip in MongoDB remains ACTIVE
    t_doc = await db.trips.find_one({"_id": ObjectId(trip_id)})
    assert t_doc["status"] == "ACTIVE"

    # 4. Driver logs back in
    login_resp = await client.post("/api/auth/login", json={"username": "DRV-001", "password": "Test@1234"})
    assert login_resp.status_code == 200
    token2 = login_resp.json()["token"]

    # 5. Driver updates location and completes trip
    await client.post(
        "/api/trip/location-update",
        json={"tripId": trip_id, "latitude": 12.3160, "longitude": 76.6510},
        headers=auth_header(token2)
    )
    end_resp = await client.post("/api/trip/end", json={"tripId": trip_id}, headers=auth_header(token2))
    assert end_resp.status_code == 200
    assert end_resp.json()["status"] == "COMPLETED"


@pytest.mark.asyncio
async def test_t4_scenario_6_case_insensitive_credential_roaming(client: AsyncClient):
    """Scenario 6: Driver logs in across devices using various case-formats without barrier."""
    # 1. Lowercase ID
    r1 = await client.post("/api/auth/login", json={"username": "drv-0111", "password": "Test@1234"})
    assert r1.status_code == 200
    assert r1.json()["user"]["driverId"] == "DRV-0111"

    # 2. Uppercase ID
    r2 = await client.post("/api/auth/login", json={"username": "DRV-0111", "password": "Test@1234"})
    assert r2.status_code == 200
    assert r2.json()["user"]["driverId"] == "DRV-0111"

    # 3. Mixed case email
    r3 = await client.post("/api/auth/login", json={"username": "JasimHussain124@gmail.com", "password": "Test@1234"})
    assert r3.status_code == 200
    assert r3.json()["user"]["driverId"] == "DRV-0111"


@pytest.mark.asyncio
async def test_t4_scenario_7_mo_driver_provisioning_to_tablet_login(client: AsyncClient, test_cleanup):
    """Scenario 7: MO registers driver without plaintext; driver logs in and sets 6-digit PIN."""
    mo_token = await get_mo_token(client)
    d_id = unique_id("DRV-ONBOARD")
    test_cleanup(user_id=d_id)
    initial_password = "TemporarySecure@2026"

    # 1. MO provisions driver
    payload = make_mo_driver_payload(d_id, password=initial_password, ambulance_id="AMB-001")
    reg_resp = await client.post(
        "/api/medical-officer/register-driver",
        json=payload,
        headers=auth_header(mo_token)
    )
    assert reg_resp.status_code == 200

    # 2. Verify zero plaintext in DB
    u = await db.users.find_one({"driverId": d_id})
    assert u.get("password") is None
    assert "password_hash" in u

    # 3. Driver authenticates on vehicle tablet
    driver_login = await client.post("/api/auth/ambulance/driver-login", json={
        "username": d_id, "password": initial_password, "deviceId": "TAB-001"
    })
    assert driver_login.status_code == 200
    driver_token = driver_login.json()["token"]

    # 4. Driver sets up 6-digit PIN
    pin_setup = await client.post(
        "/api/auth/ambulance/setup-pin",
        json={"pin": "777888", "identifier": d_id},
        headers=auth_header(driver_token)
    )
    assert pin_setup.status_code == 200
    assert pin_setup.json()["success"] is True


@pytest.mark.asyncio
async def test_t4_scenario_8_multi_device_concurrent_operation_and_isolation(client: AsyncClient):
    """Scenario 8: Concurrent operation on two independent ambulances without cross-talk or takeover."""
    # Unit 1 login
    u1_login = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001", "password": "Test@1234", "deviceId": "TAB-001"
    })
    assert u1_login.status_code == 200
    assert u1_login.json()["ambulanceId"] == "AMB-001"

    # Unit 2 login
    u2_login = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-002", "password": "Test@1234", "deviceId": "TAB-002"
    })
    assert u2_login.status_code == 200
    assert u2_login.json()["ambulanceId"] == "AMB-002"

    # Cross-takeover attempts fail
    cross1 = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001", "password": "Test@1234", "deviceId": "TAB-002"
    })
    assert cross1.status_code == 403

    cross2 = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-002", "password": "Test@1234", "deviceId": "TAB-001"
    })
    assert cross2.status_code == 403
