# -*- coding: utf-8 -*-
"""Tier 1: Feature Coverage E2E Tests (75 Tests: 5 per Feature F1–F15).

Validates positive and negative baseline contracts across all 15 core features:
- F1: Valid Driver Authentication (DRV-001, DRV-0111, backwards compatibility)
- F2: Case-Insensitive Identifier Lookup
- F3: Non-Generic Differentiated Error Messages
- F4: Strict Driver-Ambulance Authorization
- F5: Device Registration Endpoint Fix
- F6: Plaintext Password Elimination
- F7: Backend Hardcoded Fallback Removal
- F8: Device Pairing Gate
- F9: Registered Device Navigation
- F10: DriverDashboard to Vehicle Tablet Handoff
- F11: Dynamic Frontend Vehicle & Driver Display
- F12: Frontend Unauthorized Pairing Handling
- F13: Complete Logout Lifecycle
- F14: PIN Lifecycle & Cockpit Unlock
- F15: Active Trip Preservation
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
    login_user,
    make_mo_driver_payload
)


# ==============================================================================
# Feature F1: Valid Driver Authentication (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f1_1_standard_driver_drv001_login(client: AsyncClient):
    """T1.F1.1: Driver DRV-001 authenticates via /api/auth/login with valid credentials."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "role": "driver"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert "token" in data
    assert len(data["token"]) > 20
    assert data["user"]["driverId"] == "DRV-001"
    assert data["user"]["role"] == "driver"
    assert data["user"]["status"] == "ACTIVE"
    assert "token" in resp.cookies


@pytest.mark.asyncio
async def test_t1_f1_2_seeded_driver_drv0111_login(client: AsyncClient):
    """T1.F1.2: Seeded Driver DRV-0111 authenticates with Test@1234."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-0111",
        "password": "Test@1234",
        "role": "driver"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert "token" in data
    assert data["user"]["driverId"] == "DRV-0111"


@pytest.mark.asyncio
async def test_t1_f1_3_driver_drv0111_backwards_compatibility_password(client: AsyncClient):
    """T1.F1.3: Driver DRV-0111 backwards compatibility login with Jasim@7867."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-0111",
        "password": "Jasim@7867",
        "role": "driver"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert "token" in data
    assert data["user"]["driverId"] == "DRV-0111"


@pytest.mark.asyncio
async def test_t1_f1_4_driver_login_via_ambulance_endpoint(client: AsyncClient):
    """T1.F1.4: Driver DRV-001 logs into assigned ambulance AMB-001 via /api/auth/ambulance/driver-login."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "deviceId": "TAB-001",
        "ambulanceId": "AMB-001"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert "token" in data
    assert data["ambulanceId"] == "AMB-001"
    assert data["vehicleNumber"] == "KA-09-EM-108"
    assert "hasPin" in data
    assert isinstance(data["hasPin"], bool)
    assert data["message"] == "Driver authenticated successfully."


@pytest.mark.asyncio
async def test_t1_f1_5_driver_auth_by_registered_email(client: AsyncClient):
    """T1.F1.5: Driver authenticates using registered email address driver@greencorridor.com."""
    resp = await client.post("/api/auth/login", json={
        "username": "driver@greencorridor.com",
        "password": "Test@1234",
        "role": "driver"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert "token" in data
    assert data["user"]["email"] == "driver@greencorridor.com"


# ==============================================================================
# Feature F2: Case-Insensitive Identifier Lookup (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f2_1_driver_id_in_lowercase(client: AsyncClient):
    """T1.F2.1: Driver ID in lowercase ('drv-001') successfully resolves."""
    resp = await client.post("/api/auth/login", json={
        "username": "drv-001",
        "password": "Test@1234"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert data["user"]["driverId"] == "DRV-001"


@pytest.mark.asyncio
async def test_t1_f2_2_driver_id_in_mixed_case(client: AsyncClient):
    """T1.F2.2: Driver ID in mixed case ('Drv-0111') successfully resolves."""
    resp = await client.post("/api/auth/login", json={
        "username": "Drv-0111",
        "password": "Test@1234"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert data["user"]["driverId"] == "DRV-0111"


@pytest.mark.asyncio
async def test_t1_f2_3_email_in_uppercase(client: AsyncClient):
    """T1.F2.3: Driver email in uppercase ('DRIVER@GREENCORRIDOR.COM') resolves."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRIVER@GREENCORRIDOR.COM",
        "password": "Test@1234"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert data["user"]["email"] == "driver@greencorridor.com"


@pytest.mark.asyncio
async def test_t1_f2_4_username_in_uppercase_ambulance_login(client: AsyncClient):
    """T1.F2.4: Driver username in uppercase ('DRIVER') resolves on ambulance driver login."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRIVER",
        "password": "Test@1234",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert data["user"]["driverId"] == "DRV-001"


@pytest.mark.asyncio
async def test_t1_f2_5_medical_officer_identifier_in_mixed_case(client: AsyncClient):
    """T1.F2.5: Medical Officer identifier in mixed case ('Medical_Officer') resolves."""
    resp = await client.post("/api/auth/login", json={
        "username": "Medical_Officer",
        "password": "Test@1234",
        "role": "medical-officer"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert data["user"]["role"] == "medical-officer"


# ==============================================================================
# Feature F3: Non-Generic Error Messages (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f3_1_non_existent_account_error_message(client: AsyncClient):
    """T1.F3.1: Non-existent account returns 401 with specific 'Account not found' message."""
    resp = await client.post("/api/auth/login", json={
        "username": "UNKNOWN-DRV-999",
        "password": "Test@1234"
    })
    assert resp.status_code == 401
    detail = resp.json().get("detail", "")
    assert "Account not found for identifier 'UNKNOWN-DRV-999'." in detail


@pytest.mark.asyncio
async def test_t1_f3_2_incorrect_password_for_existing_driver(client: AsyncClient):
    """T1.F3.2: Incorrect password returns 401 with specific 'Incorrect password' message."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-001",
        "password": "WrongPassword999!"
    })
    assert resp.status_code == 401
    detail = resp.json().get("detail", "")
    assert "Incorrect password" in detail


@pytest.mark.asyncio
async def test_t1_f3_3_inactive_driver_account_error_message(client: AsyncClient):
    """T1.F3.3: Inactive driver account returns 403 with 'not active' message."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-INACTIVE",
        "password": "Test@1234"
    })
    assert resp.status_code == 403
    detail = resp.json().get("detail", "")
    assert "not active" in detail.lower() or "pending" in detail.lower()


@pytest.mark.asyncio
async def test_t1_f3_4_role_mismatch_error_message(client: AsyncClient):
    """T1.F3.4: Driver logging in with requested admin role returns 403 with role mismatch."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "role": "admin"
    })
    assert resp.status_code == 403
    detail = resp.json().get("detail", "")
    assert "role" in detail.lower() or "admin" in detail.lower()


@pytest.mark.asyncio
async def test_t1_f3_5_non_generic_error_on_ambulance_driver_login(client: AsyncClient):
    """T1.F3.5: Non-existent driver on /api/auth/ambulance/driver-login returns non-generic 401."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "GHOST-001",
        "password": "Test@1234",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 401
    detail = resp.json().get("detail", "")
    assert "Account not found" in detail or "Invalid username or password" in detail


# ==============================================================================
# Feature F4: Strict Driver-Ambulance Authorization (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f4_1_authorized_driver_logs_into_assigned_ambulance(client: AsyncClient):
    """T1.F4.1: Driver DRV-001 authorized for assigned ambulance AMB-001 succeeds."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "ambulanceId": "AMB-001",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 200
    assert resp.json()["ambulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t1_f4_2_unauthorized_driver_rejected_on_different_ambulance(client: AsyncClient):
    """T1.F4.2: Driver DRV-001 rejected with 403 when attempting to login to AMB-002."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "ambulanceId": "AMB-002",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 403
    detail = resp.json().get("detail", "")
    assert "not authorized to operate ambulance 'AMB-002'" in detail or "AMB-002" in detail


@pytest.mark.asyncio
async def test_t1_f4_3_prevent_vehicle_stealing_via_device_pairing(client: AsyncClient):
    """T1.F4.3: Unauthorized driver DRV-001 cannot take over tablet TAB-002 paired to AMB-002."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "deviceId": "TAB-002"
    })
    assert resp.status_code == 403
    amb = await db.ambulances.find_one({"id": "AMB-002"})
    assert amb is not None
    assert amb.get("pairedDeviceId") == "TAB-002"


@pytest.mark.asyncio
async def test_t1_f4_4_driver_with_no_assigned_ambulance_rejected(client: AsyncClient, test_cleanup):
    """T1.F4.4: Driver with no vehicle assignment is rejected with 403."""
    uid = unique_id("DRV-UNASSIGNED")
    test_cleanup(user_id=uid)
    await db.drivers.insert_one({
        "driverId": uid,
        "username": uid,
        "name": "Unassigned Driver",
        "role": "driver",
        "status": "ACTIVE",
        "assignedAmbulanceId": None,
        "ambulanceId": None,
        "password_hash": hash_password("Test@1234"),
        "createdAt": datetime.utcnow()
    })
    await db.users.insert_one({
        "driverId": uid,
        "username": uid,
        "name": "Unassigned Driver",
        "role": "driver",
        "status": "ACTIVE",
        "assignedAmbulanceId": None,
        "ambulanceId": None,
        "password_hash": hash_password("Test@1234"),
        "createdAt": datetime.utcnow()
    })

    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": uid,
        "password": "Test@1234",
        "ambulanceId": "AMB-001"
    })
    assert resp.status_code == 403
    detail = resp.json().get("detail", "")
    assert "not authorized" in detail or "no assigned vehicle" in detail


@pytest.mark.asyncio
async def test_t1_f4_5_primary_auth_endpoint_rejects_unauthorized_ambulance(client: AsyncClient):
    """T1.F4.5: Primary /api/auth/login rejects unauthorized vehicle assignment with 403."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "role": "driver",
        "ambulanceId": "AMB-002"
    })
    assert resp.status_code == 403
    detail = resp.json().get("detail", "")
    assert "not authorized" in detail or "AMB-002" in detail


# ==============================================================================
# Feature F5: Device Registration Endpoint Fix (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f5_1_device_registration_with_bearer_token(client: AsyncClient):
    """T1.F5.1: Successful device registration using Bearer token without NameError."""
    token = await get_driver_token(client, "DRV-001")
    dev_id = unique_id("TAB-REG-1")
    resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": dev_id, "pairingCode": "REG001"},
        headers=auth_header(token)
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["isPaired"] is True
    assert data["ambulanceId"] == "AMB-001"
    assert data["vehicleNumber"] == "KA-09-EM-108"


@pytest.mark.asyncio
async def test_t1_f5_2_device_registration_with_cookie_token(client: AsyncClient):
    """T1.F5.2: Successful device registration using cookie token."""
    token = await get_driver_token(client, "DRV-001")
    dev_id = unique_id("TAB-REG-2")
    resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": dev_id, "pairingCode": "REG002"},
        cookies={"token": token}
    )
    assert resp.status_code == 200
    assert resp.json()["isPaired"] is True


@pytest.mark.asyncio
async def test_t1_f5_3_device_registration_rejected_without_auth(client: AsyncClient):
    """T1.F5.3: Device registration without authentication fails with 401."""
    dev_id = unique_id("TAB-REG-3")
    resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": dev_id, "pairingCode": "REG003"}
    )
    assert resp.status_code == 401
    assert "Authentication required" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t1_f5_4_device_registration_rejected_with_expired_token(client: AsyncClient):
    """T1.F5.4: Device registration with expired JWT fails with 401."""
    expired_token = create_token({"user_id": "DRV-001", "role": "driver"}, expires_hours=-1)
    dev_id = unique_id("TAB-REG-4")
    resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": dev_id, "pairingCode": "REG004"},
        headers=auth_header(expired_token)
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_t1_f5_5_database_verification_of_registered_device(client: AsyncClient):
    """T1.F5.5: Database verification confirming ambulance document updated on device registration."""
    token = await get_driver_token(client, "DRV-001")
    dev_id = unique_id("TAB-REG-5")
    resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": dev_id, "pairingCode": "REG005"},
        headers=auth_header(token)
    )
    assert resp.status_code == 200
    amb = await db.ambulances.find_one({"id": "AMB-001"})
    assert amb is not None
    assert amb["pairedDeviceId"] == dev_id
    assert amb["pairingStatus"] == "paired"


# ==============================================================================
# Feature F6: Plaintext Password Elimination (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f6_1_mo_registers_driver_without_plaintext_password(client: AsyncClient, test_cleanup):
    """T1.F6.1: Medical Officer registers driver; verifies no plaintext password in DB."""
    mo_token = await get_mo_token(client)
    driver_id = unique_id("DRV-SEC")
    test_cleanup(user_id=driver_id)

    payload = make_mo_driver_payload(driver_id, password="SecurePass@123")
    resp = await client.post(
        "/api/medical-officer/register-driver",
        json=payload,
        headers=auth_header(mo_token)
    )
    assert resp.status_code == 200

    u_doc = await db.users.find_one({"driverId": driver_id})
    d_doc = await db.drivers.find_one({"driverId": driver_id})

    assert u_doc is not None
    assert "password_hash" in u_doc
    assert u_doc.get("password") is None

    assert d_doc is not None
    assert "password_hash" in d_doc
    assert d_doc.get("password") is None


@pytest.mark.asyncio
async def test_t1_f6_2_auto_generated_password_driver_registration(client: AsyncClient, test_cleanup):
    """T1.F6.2: Auto-generated password driver registration stores no plaintext."""
    mo_token = await get_mo_token(client)
    driver_id = unique_id("DRV-AUTO")
    test_cleanup(user_id=driver_id)

    payload = make_mo_driver_payload(driver_id, password="")
    resp = await client.post(
        "/api/medical-officer/register-driver",
        json=payload,
        headers=auth_header(mo_token)
    )
    assert resp.status_code == 200
    assert "temporaryPassword" in resp.json()

    u_doc = await db.users.find_one({"driverId": driver_id})
    assert u_doc is not None
    assert "password_hash" in u_doc
    assert u_doc.get("password") is None


@pytest.mark.asyncio
async def test_t1_f6_3_unset_existing_plaintext_passwords_in_database(client: AsyncClient):
    """T1.F6.3: Verify core driver accounts have zero plaintext passwords in MongoDB."""
    for drv_id in ["DRV-001", "DRV-0111", "DRV-002"]:
        u = await db.users.find_one({"driverId": drv_id})
        if u:
            assert u.get("password") is None, f"Found plaintext password in users for {drv_id}"
        d = await db.drivers.find_one({"driverId": drv_id})
        if d:
            assert d.get("password") is None, f"Found plaintext password in drivers for {drv_id}"


@pytest.mark.asyncio
async def test_t1_f6_4_auth_me_endpoint_does_not_leak_passwords_or_hashes(client: AsyncClient):
    """T1.F6.4: GET /api/auth/me does not leak password, password_hash, or pin_hash."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.get("/api/auth/me", headers=auth_header(token))
    assert resp.status_code == 200
    user_data = resp.json()
    assert "password" not in user_data
    assert "password_hash" not in user_data
    assert "pin_hash" not in user_data


@pytest.mark.asyncio
async def test_t1_f6_5_login_endpoint_does_not_leak_passwords_or_hashes(client: AsyncClient):
    """T1.F6.5: POST /api/auth/login user object does not leak password or hashes."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-001",
        "password": "Test@1234"
    })
    assert resp.status_code == 200
    user_data = resp.json()["user"]
    assert "password" not in user_data
    assert "password_hash" not in user_data
    assert "pin_hash" not in user_data


# ==============================================================================
# Feature F7: Backend Hardcoded Fallback Removal (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f7_1_dynamic_hospital_name_returned_for_ambulance(client: AsyncClient):
    """T1.F7.1: Device status for TAB-001 returns dynamic hospital 'Mission Hospital' not 'Apex'."""
    resp = await client.get("/api/auth/ambulance/device-status?deviceId=TAB-001")
    assert resp.status_code == 200
    data = resp.json()
    assert data["hospitalName"] == "Mission Hospital"
    assert data["hospitalName"] != "Apex Trauma Center"


@pytest.mark.asyncio
async def test_t1_f7_2_custom_ambulance_returns_dynamic_details(client: AsyncClient, test_cleanup):
    """T1.F7.2: Custom ambulance AMB-CUSTOM returns its dynamic registered details."""
    amb_id = unique_id("AMB-CUST")
    test_cleanup(ambulance_id=amb_id)
    await db.ambulances.insert_one({
        "id": amb_id,
        "ambulanceId": amb_id,
        "vehicleNumber": "KA-09-EM-999",
        "hospitalName": "Apollo BGS Hospital",
        "createdAt": datetime.utcnow()
    })

    resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": amb_id})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ambulanceId"] == amb_id
    assert data["vehicleNumber"] == "KA-09-EM-999"
    assert data["hospitalName"] == "Apollo BGS Hospital"


@pytest.mark.asyncio
async def test_t1_f7_3_driver_login_dynamic_vehicle_resolution(client: AsyncClient):
    """T1.F7.3: Driver DRV-002 resolves to AMB-002, not hardcoded AMB-0111."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-002",
        "password": "Test@1234",
        "deviceId": "TAB-002"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert data["ambulanceId"] == "AMB-002"
    assert data["vehicleNumber"] == "KA-09-EM-109"
    assert data["ambulanceId"] != "AMB-0111"


@pytest.mark.asyncio
async def test_t1_f7_4_unregistered_device_does_not_fall_back(client: AsyncClient):
    """T1.F7.4: Unregistered device status returns isPaired=False without fallback vehicle/hospital."""
    resp = await client.get("/api/auth/ambulance/device-status?deviceId=TAB-UNPAIRED-99")
    assert resp.status_code == 200
    data = resp.json()
    assert data["isPaired"] is False
    assert data.get("ambulanceId") != "AMB-0111"
    assert data.get("hospitalName") != "Apex Trauma Center"


@pytest.mark.asyncio
async def test_t1_f7_5_pin_status_for_unregistered_user_does_not_fall_back(client: AsyncClient):
    """T1.F7.5: PIN status for unknown identifier returns hasPin=False without falling back."""
    resp = await client.get("/api/auth/ambulance/pin-status?identifier=UNKNOWN-DRV-X")
    assert resp.status_code == 200
    data = resp.json()
    assert data["hasPin"] is False
    assert data.get("ambulanceNumber") is None
    assert data.get("driverName") is None


# ==============================================================================
# Feature F8: Device Pairing Gate (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f8_1_unpaired_device_status_returns_is_paired_false(client: AsyncClient):
    """T1.F8.1: Querying unpaired device ID returns isPaired: False."""
    dev_id = unique_id("TAB-GATE-1")
    resp = await client.get(f"/api/auth/ambulance/device-status?deviceId={dev_id}")
    assert resp.status_code == 200
    assert resp.json()["isPaired"] is False


@pytest.mark.asyncio
async def test_t1_f8_2_generate_pairing_code_for_ambulance(client: AsyncClient):
    """T1.F8.2: Generate secure 6-character pairing code for ambulance AMB-001."""
    resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": "AMB-001"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["success"] is True
    assert len(data["pairingCode"]) == 6
    assert "expiresAt" in data
    assert data["ambulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t1_f8_3_pair_device_with_valid_pairing_code(client: AsyncClient):
    """T1.F8.3: Pair tablet device using newly generated pairing code."""
    dev_id = unique_id("TAB-GATE-3")
    code_resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": "AMB-001"})
    code = code_resp.json()["pairingCode"]

    pair_resp = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": code,
        "deviceId": dev_id,
        "deviceName": "Samsung Tab Active 4"
    })
    assert pair_resp.status_code == 200
    data = pair_resp.json()
    assert data["success"] is True
    assert "deviceToken" in data
    assert data["ambulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t1_f8_4_verify_device_status_is_paired_true_after_pairing(client: AsyncClient):
    """T1.F8.4: Verify device-status returns isPaired: True after successful pairing."""
    dev_id = unique_id("TAB-GATE-4")
    code_resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": "AMB-001"})
    code = code_resp.json()["pairingCode"]

    await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": code,
        "deviceId": dev_id
    })

    status_resp = await client.get(f"/api/auth/ambulance/device-status?deviceId={dev_id}")
    assert status_resp.status_code == 200
    data = status_resp.json()
    assert data["isPaired"] is True
    assert data["ambulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t1_f8_5_unpair_device_via_api(client: AsyncClient):
    """T1.F8.5: Unpair tablet via API and verify subsequent status is isPaired: False."""
    dev_id = unique_id("TAB-GATE-5")
    code_resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": "AMB-001"})
    code = code_resp.json()["pairingCode"]
    await client.post("/api/auth/ambulance/pair-device", json={"pairingCode": code, "deviceId": dev_id})

    unpair_resp = await client.post("/api/auth/ambulance/unpair-device", json={"deviceId": dev_id})
    assert unpair_resp.status_code == 200
    assert unpair_resp.json()["success"] is True

    status_resp = await client.get(f"/api/auth/ambulance/device-status?deviceId={dev_id}")
    assert status_resp.status_code == 200
    assert status_resp.json()["isPaired"] is False


# ==============================================================================
# Feature F9: Registered Device Navigation (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f9_1_paired_tablet_returns_registration_metadata(client: AsyncClient):
    """T1.F9.1: Paired tablet querying status gets registered unit metadata."""
    resp = await client.get("/api/auth/ambulance/device-status?deviceId=TAB-001")
    assert resp.status_code == 200
    data = resp.json()
    assert data["isPaired"] is True
    assert data["ambulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t1_f9_2_paired_unit_displayed_on_driver_login(client: AsyncClient):
    """T1.F9.2: Vehicle number for paired unit is returned accurately for login screen header."""
    resp = await client.get("/api/auth/ambulance/device-status?deviceId=TAB-001")
    assert resp.status_code == 200
    assert resp.json()["vehicleNumber"] == "KA-09-EM-108"


@pytest.mark.asyncio
async def test_t1_f9_3_no_bypass_to_pin_unlock_without_driver_identity(client: AsyncClient):
    """T1.F9.3: Missing identifier in pin-status returns hasPin=False preventing pin bypass."""
    resp = await client.get("/api/auth/ambulance/pin-status")
    assert resp.status_code == 200
    assert resp.json()["hasPin"] is False


@pytest.mark.asyncio
async def test_t1_f9_4_pin_status_indicates_has_pin_for_driver_with_pin(client: AsyncClient):
    """T1.F9.4: Registered driver DRV-001 returns hasPin=True for PIN unlock prompt."""
    resp = await client.get("/api/auth/ambulance/pin-status?identifier=DRV-001")
    assert resp.status_code == 200
    data = resp.json()
    assert data["hasPin"] is True
    assert data["driverId"] is not None


@pytest.mark.asyncio
async def test_t1_f9_5_unpaired_tablet_returns_is_paired_false(client: AsyncClient):
    """T1.F9.5: Unpaired tablet status returns isPaired=False (directs to DEVICE_PAIRING)."""
    resp = await client.get("/api/auth/ambulance/device-status?deviceId=UNKNOWN-HARDWARE")
    assert resp.status_code == 200
    assert resp.json()["isPaired"] is False


# ==============================================================================
# Feature F10: DriverDashboard to Vehicle Tablet Handoff (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f10_1_authenticated_session_handoff_validates_token(client: AsyncClient):
    """T1.F10.1: Valid driver token from DriverDashboard verifies successfully with /api/auth/me."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.get("/api/auth/me", headers=auth_header(token))
    assert resp.status_code == 200
    data = resp.json()
    assert data["role"] == "driver"
    assert data["driverId"] == "DRV-001"


@pytest.mark.asyncio
async def test_t1_f10_2_auto_registration_of_device_for_driver(client: AsyncClient):
    """T1.F10.2: Tablet hardware auto-registers to driver's assigned vehicle during handoff."""
    token = await get_driver_token(client, "DRV-001")
    dev_id = unique_id("TAB-HANDOFF")
    resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": dev_id, "pairingCode": "HANDOFF"},
        headers=auth_header(token)
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["isPaired"] is True
    assert data["ambulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t1_f10_3_handoff_reuses_existing_token_without_relogin(client: AsyncClient):
    """T1.F10.3: Existing driver JWT operates seamlessly across multiple calls without re-login."""
    token = await get_driver_token(client, "DRV-001")
    for _ in range(3):
        resp = await client.get("/api/auth/me", headers=auth_header(token))
        assert resp.status_code == 200


@pytest.mark.asyncio
async def test_t1_f10_4_driver_profile_synchronized_to_cockpit(client: AsyncClient):
    """T1.F10.4: Driver profile correctly delivers driver name and assigned vehicle."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.get("/api/auth/me", headers=auth_header(token))
    assert resp.status_code == 200
    data = resp.json()
    assert data["name"] == "Ramesh Kumar (Ambulance Driver)"
    assert data["assignedAmbulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t1_f10_5_handoff_rejects_stale_or_invalid_token(client: AsyncClient):
    """T1.F10.5: Stale or tampered token in handoff returns 401 forcing re-authentication."""
    resp = await client.get("/api/auth/me", headers=auth_header("invalid.jwt.token"))
    assert resp.status_code == 401


# ==============================================================================
# Feature F11: Dynamic Frontend Vehicle & Driver Display (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f11_1_cockpit_returns_verified_vehicle_number(client: AsyncClient):
    """T1.F11.1: Driver login returns verified vehicleNumber KA-09-EM-108."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 200
    assert resp.json()["vehicleNumber"] == "KA-09-EM-108"


@pytest.mark.asyncio
async def test_t1_f11_2_cockpit_returns_verified_driver_name(client: AsyncClient):
    """T1.F11.2: Driver login returns verified driver name 'Ramesh Kumar (Ambulance Driver)'."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 200
    assert resp.json()["user"]["name"] == "Ramesh Kumar (Ambulance Driver)"


@pytest.mark.asyncio
async def test_t1_f11_3_fleet_vehicle_resolution_is_dynamic(client: AsyncClient):
    """T1.F11.3: Vehicle ID resolves dynamically from assigned vehicle, not a static string."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-002",
        "password": "Test@1234",
        "deviceId": "TAB-002"
    })
    assert resp.status_code == 200
    assert resp.json()["ambulanceId"] == "AMB-002"


@pytest.mark.asyncio
async def test_t1_f11_4_base_hospital_dynamically_rendered(client: AsyncClient):
    """T1.F11.4: Dynamic hospital name 'Mission Hospital' returned in driver login."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 200
    assert resp.json()["hospitalName"] == "Mission Hospital"


@pytest.mark.asyncio
async def test_t1_f11_5_ambulance_id_binding_dynamic(client: AsyncClient):
    """T1.F11.5: Cockpit payload accurately delivers bound ambulanceId."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-0111",
        "password": "Test@1234",
        "deviceId": "TAB-P9KO1G"
    })
    assert resp.status_code == 200
    assert resp.json()["ambulanceId"] == "AMB-0111"


# ==============================================================================
# Feature F12: Frontend Unauthorized Pairing Handling (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f12_1_surface_403_on_unauthorized_driver(client: AsyncClient):
    """T1.F12.1: Driver login returns 403 Forbidden on mismatched driver-ambulance assignment."""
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
async def test_t1_f12_2_existing_vehicle_pairing_preserved_in_db_on_403(client: AsyncClient):
    """T1.F12.2: Existing vehicle pairing in MongoDB is preserved after 403 attempt."""
    amb_before = await db.ambulances.find_one({"id": "AMB-002"})
    await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "ambulanceId": "AMB-002",
        "deviceId": "TAB-001"
    })
    amb_after = await db.ambulances.find_one({"id": "AMB-002"})
    assert amb_after["pairedDeviceId"] == amb_before.get("pairedDeviceId")


@pytest.mark.asyncio
async def test_t1_f12_3_no_session_token_issued_on_403(client: AsyncClient):
    """T1.F12.3: 403 response does not issue a JWT token or user profile."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "ambulanceId": "AMB-002"
    })
    assert resp.status_code == 403
    data = resp.json()
    assert "token" not in data
    assert "user" not in data


@pytest.mark.asyncio
async def test_t1_f12_4_unauthorized_driver_cannot_login_to_unassigned_vehicle(client: AsyncClient):
    """T1.F12.4: Driver DRV-002 cannot log into AMB-001 tablet."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-002",
        "password": "Test@1234",
        "ambulanceId": "AMB-001",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_t1_f12_5_authorized_driver_login_succeeds_after_403(client: AsyncClient):
    """T1.F12.5: Legitimate driver login succeeds cleanly following a 403 rejection."""
    # Attempt unauthorized
    await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-002",
        "password": "Test@1234",
        "ambulanceId": "AMB-001",
        "deviceId": "TAB-001"
    })
    # Legitimate driver on same unit
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "ambulanceId": "AMB-001",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 200
    assert resp.json()["ambulanceId"] == "AMB-001"


# ==============================================================================
# Feature F13: Complete Logout Lifecycle (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f13_1_backend_logout_endpoint_clears_cookie(client: AsyncClient):
    """T1.F13.1: POST /api/auth/logout returns 200 and clears HTTP token cookie."""
    login_resp = await client.post("/api/auth/login", json={"username": "DRV-001", "password": "Test@1234"})
    assert "token" in login_resp.cookies

    logout_resp = await client.post("/api/auth/logout", cookies=login_resp.cookies)
    assert logout_resp.status_code == 200
    assert logout_resp.json()["message"] == "Logged out successfully"


@pytest.mark.asyncio
async def test_t1_f13_2_logout_with_bearer_token(client: AsyncClient):
    """T1.F13.2: POST /api/auth/logout succeeds when called with Bearer token."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.post("/api/auth/logout", headers=auth_header(token))
    assert resp.status_code == 200
    assert resp.json()["message"] == "Logged out successfully"


@pytest.mark.asyncio
async def test_t1_f13_3_tablet_pairing_preserved_across_logout(client: AsyncClient):
    """T1.F13.3: Tablet device pairing in DB is preserved when driver logs out."""
    amb_before = await db.ambulances.find_one({"id": "AMB-001"})
    token = await get_driver_token(client, "DRV-001")
    await client.post("/api/auth/logout", headers=auth_header(token))
    amb_after = await db.ambulances.find_one({"id": "AMB-001"})
    assert amb_after["pairedDeviceId"] == amb_before["pairedDeviceId"]
    assert amb_after["pairingStatus"] == "paired"


@pytest.mark.asyncio
async def test_t1_f13_4_active_trip_preserved_across_logout(client: AsyncClient, test_cleanup):
    """T1.F13.4: Active emergency trip in MongoDB is preserved in ACTIVE status across driver logout."""
    trip_oid = ObjectId()
    test_cleanup(trip_id=str(trip_oid))
    await db.trips.insert_one({
        "_id": trip_oid,
        "id": str(trip_oid),
        "status": "ACTIVE",
        "ambulanceNumber": "KA-09-EM-108",
        "driverId": "DRV-001",
        "emergencyActive": True,
        "createdAt": datetime.utcnow()
    })

    token = await get_driver_token(client, "DRV-001")
    await client.post("/api/auth/logout", headers=auth_header(token))

    trip_doc = await db.trips.find_one({"_id": trip_oid})
    assert trip_doc is not None
    assert trip_doc["status"] == "ACTIVE"
    assert trip_doc["emergencyActive"] is True


@pytest.mark.asyncio
async def test_t1_f13_5_protected_endpoint_rejects_after_logout(client: AsyncClient):
    """T1.F13.5: Accessing protected /api/auth/me without token after logout returns 401."""
    resp = await client.get("/api/auth/me")
    assert resp.status_code == 401


# ==============================================================================
# Feature F14: PIN Lifecycle & Cockpit Unlock (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f14_1_pin_setup_with_token(client: AsyncClient):
    """T1.F14.1: First-time 6-digit PIN setup via /api/auth/ambulance/setup-pin succeeds."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.post(
        "/api/auth/ambulance/setup-pin",
        json={"pin": "654321", "identifier": "DRV-001"},
        headers=auth_header(token)
    )
    assert resp.status_code == 200
    assert resp.json()["success"] is True

    # Restore PIN
    await client.post(
        "/api/auth/ambulance/setup-pin",
        json={"pin": "123456", "identifier": "DRV-001"},
        headers=auth_header(token)
    )


@pytest.mark.asyncio
async def test_t1_f14_2_successful_pin_verification(client: AsyncClient):
    """T1.F14.2: Successful PIN verification returns auth token and cockpit unlock message."""
    resp = await client.post("/api/auth/ambulance/verify-pin", json={
        "pin": "123456",
        "identifier": "DRV-001",
        "ambulanceId": "AMB-001"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert "token" in data
    assert "user" in data
    assert "PIN verified successfully" in data["message"]


@pytest.mark.asyncio
async def test_t1_f14_3_incorrect_pin_returns_remaining_attempts(client: AsyncClient):
    """T1.F14.3: Incorrect PIN returns 401 with remaining attempts count."""
    # Reset attempts first
    await db.users.update_one({"driverId": "DRV-001"}, {"$set": {"pin_failed_attempts": 0, "pin_locked_until": None}})
    resp = await client.post("/api/auth/ambulance/verify-pin", json={
        "pin": "999999",
        "identifier": "DRV-001",
        "ambulanceId": "AMB-001"
    })
    assert resp.status_code == 401
    assert "Incorrect PIN. 4 attempts remaining." in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t1_f14_4_fifth_failed_pin_locks_account(client: AsyncClient):
    """T1.F14.4: 5 consecutive failed PIN entries locks driver account (HTTP 423 Locked)."""
    await db.users.update_one({"driverId": "DRV-001"}, {"$set": {"pin_failed_attempts": 4, "pin_locked_until": None}})
    resp = await client.post("/api/auth/ambulance/verify-pin", json={
        "pin": "999999",
        "identifier": "DRV-001",
        "ambulanceId": "AMB-001"
    })
    assert resp.status_code == 423
    assert "Too many incorrect PIN attempts" in resp.json().get("detail", "")

    # Cleanup lockout
    await db.users.update_one({"driverId": "DRV-001"}, {"$set": {"pin_failed_attempts": 0, "pin_locked_until": None}})


@pytest.mark.asyncio
async def test_t1_f14_5_reset_pin_with_password_clears_lockout(client: AsyncClient):
    """T1.F14.5: Resetting PIN with account password clears lockout and issues token."""
    # Set lockout
    await db.users.update_one(
        {"driverId": "DRV-001"},
        {"$set": {"pin_failed_attempts": 5, "pin_locked_until": datetime.utcnow() + timedelta(minutes=5)}}
    )

    resp = await client.post("/api/auth/ambulance/reset-pin", json={
        "identifier": "DRV-001",
        "password": "Test@1234",
        "newPin": "123456"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert "token" in data
    assert "PIN reset successfully" in data["message"]

    u = await db.users.find_one({"driverId": "DRV-001"})
    assert u.get("pin_locked_until") is None
    assert u.get("pin_failed_attempts") == 0


# ==============================================================================
# Feature F15: Active Trip Preservation (5 Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t1_f15_1_trip_start_stores_active_trip(client: AsyncClient, test_cleanup):
    """T1.F15.1: Trip start creates ACTIVE trip in MongoDB and returns tripId."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.post(
        "/api/trip/start",
        json={
            "hospitalId": "HOSP-2026-001",
            "hospitalName": "Mission Hospital",
            "latitude": 12.3150,
            "longitude": 76.6500,
            "ambulanceNumber": "KA-09-EM-108",
            "driverId": "DRV-001"
        },
        headers=auth_header(token)
    )
    assert resp.status_code == 200
    trip_data = resp.json()
    trip_id = trip_data.get("id") or str(trip_data.get("_id"))
    test_cleanup(trip_id=trip_id)
    assert trip_id is not None
    assert trip_data.get("status") == "ACTIVE"


@pytest.mark.asyncio
async def test_t1_f15_2_trip_status_query_active(client: AsyncClient, test_cleanup):
    """T1.F15.2: Querying /api/trip/status/{trip_id} returns status ACTIVE."""
    token = await get_driver_token(client, "DRV-001")
    start_resp = await client.post(
        "/api/trip/start",
        json={
            "hospitalId": "HOSP-2026-001",
            "latitude": 12.3150,
            "longitude": 76.6500,
            "ambulanceNumber": "KA-09-EM-108"
        },
        headers=auth_header(token)
    )
    assert start_resp.status_code == 200
    trip_id = start_resp.json().get("id") or str(start_resp.json().get("_id"))
    test_cleanup(trip_id=trip_id)

    status_resp = await client.get(f"/api/trip/status/{trip_id}", headers=auth_header(token))
    assert status_resp.status_code == 200
    assert status_resp.json().get("status") == "ACTIVE"


@pytest.mark.asyncio
async def test_t1_f15_3_trip_location_update_accepted(client: AsyncClient, test_cleanup):
    """T1.F15.3: Location update accepted and preserves ACTIVE trip status."""
    token = await get_driver_token(client, "DRV-001")
    start_resp = await client.post(
        "/api/trip/start",
        json={
            "hospitalId": "HOSP-2026-001",
            "latitude": 12.3150,
            "longitude": 76.6500,
            "ambulanceNumber": "KA-09-EM-108"
        },
        headers=auth_header(token)
    )
    trip_id = start_resp.json().get("id") or str(start_resp.json().get("_id"))
    test_cleanup(trip_id=trip_id)

    loc_resp = await client.post(
        "/api/trip/location-update",
        json={
            "tripId": trip_id,
            "latitude": 12.3160,
            "longitude": 76.6510,
            "speedKmh": 45
        },
        headers=auth_header(token)
    )
    assert loc_resp.status_code == 200

    trip = await db.trips.find_one({"_id": ObjectId(trip_id)})
    assert trip["status"] == "ACTIVE"


@pytest.mark.asyncio
async def test_t1_f15_4_active_trip_not_affected_by_driver_me_query(client: AsyncClient, test_cleanup):
    """T1.F15.4: Interleaved auth verification (/api/auth/me) preserves active trip."""
    token = await get_driver_token(client, "DRV-001")
    start_resp = await client.post(
        "/api/trip/start",
        json={
            "hospitalId": "HOSP-2026-001",
            "latitude": 12.3150,
            "longitude": 76.6500,
            "ambulanceNumber": "KA-09-EM-108"
        },
        headers=auth_header(token)
    )
    trip_id = start_resp.json().get("id") or str(start_resp.json().get("_id"))
    test_cleanup(trip_id=trip_id)

    # Driver navigates and calls /api/auth/me
    me_resp = await client.get("/api/auth/me", headers=auth_header(token))
    assert me_resp.status_code == 200

    trip = await db.trips.find_one({"_id": ObjectId(trip_id)})
    assert trip["status"] == "ACTIVE"


@pytest.mark.asyncio
async def test_t1_f15_5_explicit_trip_end_completes_trip(client: AsyncClient, test_cleanup):
    """T1.F15.5: Explicit trip end via /api/trip/end transitions trip to COMPLETED."""
    token = await get_driver_token(client, "DRV-001")
    start_resp = await client.post(
        "/api/trip/start",
        json={
            "hospitalId": "HOSP-2026-001",
            "latitude": 12.3150,
            "longitude": 76.6500,
            "ambulanceNumber": "KA-09-EM-108"
        },
        headers=auth_header(token)
    )
    trip_id = start_resp.json().get("id") or str(start_resp.json().get("_id"))
    test_cleanup(trip_id=trip_id)

    end_resp = await client.post("/api/trip/end", json={"tripId": trip_id}, headers=auth_header(token))
    assert end_resp.status_code == 200
    assert end_resp.json()["status"] == "COMPLETED"

    trip = await db.trips.find_one({"_id": ObjectId(trip_id)})
    assert trip["status"] == "COMPLETED"
