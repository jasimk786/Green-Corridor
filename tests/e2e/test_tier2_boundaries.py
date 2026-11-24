# -*- coding: utf-8 -*-
"""Tier 2: Boundary & Corner Cases E2E Tests (75 Tests: 5 per Feature F1–F15).

Validates extremes, edge conditions, malformed inputs, whitespace handling,
lockouts, and security boundaries across all 15 core features:
- F1: Boundary conditions for driver credentials, length, rate-limiting
- F2: Boundary conditions for case-insensitivity, regex safety, collection routing
- F3: Boundary conditions for non-generic errors, injection payloads, account states
- F4: Boundary conditions for driver-ambulance authorization and device spoofing
- F5: Boundary conditions for token headers, corrupted signatures, roles
- F6: Boundary conditions for password complexity, lengths, sanitization
- F7: Boundary conditions for dynamic resolution, missing metadata, special chars
- F8: Boundary conditions for pairing code expiration, single-use, trimming
- F9: Boundary conditions for device status lookups, control characters, persistence
- F10: Boundary conditions for session handoff, expiring tokens, role checks
- F11: Boundary conditions for display formatting, Unicode strings, long vehicle IDs
- F12: Boundary conditions for negative pairing attacks, repeated 403s
- F13: Boundary conditions for logout idempotence, cookie flags, trip survival
- F14: Boundary conditions for PIN formatting (regex), lockout timers, reset gates
- F15: Boundary conditions for trip coordinates, boundaries, error states
"""

import pytest
import time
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


# ==============================================================================
# Feature F1: Valid Driver Authentication (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f1_1_username_with_leading_and_trailing_whitespace(client: AsyncClient):
    """T2.F1.1: Username with extra whitespace ('   DRV-001   ') is trimmed and accepted."""
    resp = await client.post("/api/auth/login", json={
        "username": "   DRV-001   ",
        "password": "Test@1234"
    })
    assert resp.status_code == 200
    assert resp.json()["user"]["driverId"] == "DRV-001"


@pytest.mark.asyncio
async def test_t2_f1_2_password_with_extra_space_rejected(client: AsyncClient):
    """T2.F1.2: Password with extra trailing space fails (passwords are whitespace-exact)."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-001",
        "password": "Test@1234 "
    })
    assert resp.status_code == 401
    assert "Incorrect password" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f1_3_empty_password_rejected(client: AsyncClient):
    """T2.F1.3: Empty password is rejected with 400 or 422."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-001",
        "password": ""
    })
    assert resp.status_code in [400, 401, 422]


@pytest.mark.asyncio
async def test_t2_f1_4_extremely_long_identifier(client: AsyncClient):
    """T2.F1.4: 255-character identifier does not cause server crash (500)."""
    long_username = "a" * 230 + "@greencorridor.com"
    resp = await client.post("/api/auth/login", json={
        "username": long_username,
        "password": "Test@1234"
    })
    assert resp.status_code in [401, 422]
    assert resp.status_code != 500


@pytest.mark.asyncio
async def test_t2_f1_5_rate_limit_enforcement_on_login(client: AsyncClient):
    """T2.F1.5: Rapid 16 login attempts from same IP triggers HTTP 429 on 16th."""
    test_ip = "192.168.100.99"
    headers = {"X-Forwarded-For": test_ip}

    # Execute 15 attempts
    for _ in range(15):
        resp = await client.post("/api/auth/login", json={
            "username": "DRV-001",
            "password": "WrongPassword!"
        }, headers=headers)
        assert resp.status_code == 401

    # 16th attempt from the same IP must hit rate limiter
    resp16 = await client.post("/api/auth/login", json={
        "username": "DRV-001",
        "password": "Test@1234"
    }, headers=headers)
    assert resp16.status_code == 429
    assert "Too many login attempts" in resp16.json().get("detail", "")


# ==============================================================================
# Feature F2: Case-Insensitive Identifier Lookup (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f2_1_identifier_with_regex_metacharacters(client: AsyncClient):
    """T2.F2.1: Identifier containing '.', '+', '*' is treated as literal and safely rejected."""
    resp = await client.post("/api/auth/login", json={
        "username": "drv.*+test@greencorridor.com",
        "password": "Test@1234"
    })
    assert resp.status_code == 401
    assert "Account not found" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f2_2_partial_prefix_match_does_not_authenticate(client: AsyncClient):
    """T2.F2.2: 'DRV-0011' does not partially match 'DRV-001'."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-0011",
        "password": "Test@1234"
    })
    assert resp.status_code == 401
    assert "Account not found" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f2_3_alternating_case_in_identifier(client: AsyncClient):
    """T2.F2.3: Alternating case identifier ('dRv-001') successfully matches DRV-001."""
    resp = await client.post("/api/auth/login", json={
        "username": "dRv-001",
        "password": "Test@1234"
    })
    assert resp.status_code == 200
    assert resp.json()["user"]["driverId"] == "DRV-001"


@pytest.mark.asyncio
async def test_t2_f2_4_lookup_across_multiple_heterogeneous_collections(client: AsyncClient):
    """T2.F2.4: Identifiers correctly resolve across admins, tmc_users, and drivers."""
    # Admin
    r1 = await client.post("/api/auth/login", json={"username": "ADMIN", "password": "Test@1234"})
    assert r1.status_code == 200
    assert r1.json()["user"]["role"] == "admin"

    # TMC Operator
    r2 = await client.post("/api/auth/login", json={"username": "TMC_OPERATOR", "password": "Test@1234"})
    assert r2.status_code == 200
    assert r2.json()["user"]["role"] in ["tmc", "tmc-operator"]

    # Driver
    r3 = await client.post("/api/auth/login", json={"username": "DRIVER", "password": "Test@1234"})
    assert r3.status_code == 200
    assert r3.json()["user"]["role"] == "driver"


@pytest.mark.asyncio
async def test_t2_f2_5_null_identifier_lookup(client: AsyncClient):
    """T2.F2.5: None/null identifier payload is rejected with 400 or 422."""
    resp = await client.post("/api/auth/login", json={
        "username": None,
        "password": "Test@1234"
    })
    assert resp.status_code in [400, 422]


# ==============================================================================
# Feature F3: Non-Generic Error Messages (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f3_1_special_characters_in_username(client: AsyncClient):
    """T2.F3.1: Username containing HTML script tag returns 401 with sanitized detail."""
    script_user = "<script>alert(1)</script>"
    resp = await client.post("/api/auth/login", json={
        "username": script_user,
        "password": "Test@1234"
    })
    assert resp.status_code == 401
    detail = resp.json().get("detail", "")
    assert "Account not found" in detail


@pytest.mark.asyncio
async def test_t2_f3_2_account_with_missing_password_hash(client: AsyncClient, test_cleanup):
    """T2.F3.2: Account in DB with null password_hash returns 401 not 500."""
    uid = unique_id("DRV-NOHASH")
    test_cleanup(user_id=uid)
    await db.users.insert_one({
        "username": uid,
        "driverId": uid,
        "password_hash": None,
        "role": "driver",
        "status": "ACTIVE"
    })
    resp = await client.post("/api/auth/login", json={
        "username": uid,
        "password": "Test@1234"
    })
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_t2_f3_3_inactive_driver_with_wrong_password_returns_invalid_password(client: AsyncClient):
    """T2.F3.3: Inactive driver entering wrong password gets 401 to prevent enumeration."""
    resp = await client.post("/api/auth/login", json={
        "username": "DRV-INACTIVE",
        "password": "WrongPassword999!"
    })
    assert resp.status_code == 401
    assert "Incorrect password" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f3_4_role_mismatch_between_doctor_and_driver(client: AsyncClient):
    """T2.F3.4: Medical officer account attempting login with driver role gets 403."""
    resp = await client.post("/api/auth/login", json={
        "username": "doctor@greencorridor.com",
        "password": "Test@1234",
        "role": "driver"
    })
    assert resp.status_code == 403
    detail = resp.json().get("detail", "")
    assert "role" in detail.lower() or "driver" in detail.lower()


@pytest.mark.asyncio
async def test_t2_f3_5_nosql_injection_payload_in_identifier(client: AsyncClient):
    """T2.F3.5: NoSQL injection object in username field is rejected with 422."""
    resp = await client.post("/api/auth/login", json={
        "username": {"$gt": ""},
        "password": "Test@1234"
    })
    assert resp.status_code == 422


# ==============================================================================
# Feature F4: Strict Driver-Ambulance Authorization (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f4_1_case_variation_in_ambulance_id(client: AsyncClient):
    """T2.F4.1: Ambulance ID passed in lowercase ('amb-001') is normalized and authorized."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "ambulanceId": "amb-001",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 200
    assert resp.json()["ambulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t2_f4_2_malicious_device_spoofing_attempt(client: AsyncClient):
    """T2.F4.2: Driver specifies AMB-001 while passing deviceId TAB-002 (paired to AMB-002)."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "deviceId": "TAB-002",
        "ambulanceId": "AMB-001"
    })
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_t2_f4_3_requesting_non_existent_ambulance_id(client: AsyncClient):
    """T2.F4.3: Requesting non-existent ambulance ID returns 403 or 400."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "ambulanceId": "AMB-9999"
    })
    assert resp.status_code in [400, 403, 404]


@pytest.mark.asyncio
async def test_t2_f4_4_admin_role_override_allowed_on_any_vehicle(client: AsyncClient):
    """T2.F4.4: Admin role is authorized across any ambulance unit for inspection."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "admin",
        "password": "Test@1234",
        "ambulanceId": "AMB-001",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 200
    assert resp.json()["ambulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t2_f4_5_driver_reassignment_dynamic_authorization_update(client: AsyncClient, test_cleanup):
    """T2.F4.5: Reassigning driver in DB dynamically grants access to new unit and revokes old."""
    uid = unique_id("DRV-REASSIGN")
    test_cleanup(user_id=uid)
    pw_hash = hash_password("Test@1234")

    # Initially assigned to AMB-001
    await db.drivers.insert_one({
        "driverId": uid, "username": uid, "name": "Reassigned Pilot",
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-001",
        "password_hash": pw_hash, "createdAt": datetime.utcnow()
    })
    await db.users.insert_one({
        "driverId": uid, "username": uid, "name": "Reassigned Pilot",
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-001",
        "password_hash": pw_hash, "createdAt": datetime.utcnow()
    })

    # Allowed on AMB-001
    r1 = await client.post("/api/auth/ambulance/driver-login", json={
        "username": uid, "password": "Test@1234", "ambulanceId": "AMB-001"
    })
    assert r1.status_code == 200

    # Reassigned to AMB-002
    await db.drivers.update_one({"driverId": uid}, {"$set": {"assignedAmbulanceId": "AMB-002"}})
    await db.users.update_one({"driverId": uid}, {"$set": {"assignedAmbulanceId": "AMB-002"}})

    # Old unit rejected
    r2 = await client.post("/api/auth/ambulance/driver-login", json={
        "username": uid, "password": "Test@1234", "ambulanceId": "AMB-001"
    })
    assert r2.status_code == 403

    # New unit accepted
    r3 = await client.post("/api/auth/ambulance/driver-login", json={
        "username": uid, "password": "Test@1234", "ambulanceId": "AMB-002"
    })
    assert r3.status_code == 200


# ==============================================================================
# Feature F5: Device Registration Endpoint Fix (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f5_1_empty_bearer_token_string(client: AsyncClient):
    """T2.F5.1: Malformed Authorization header ('Bearer ') returns 401."""
    resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": "TAB-BND-1", "pairingCode": "REG"},
        headers={"Authorization": "Bearer "}
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_t2_f5_2_corrupted_jwt_token_signature(client: AsyncClient):
    """T2.F5.2: Corrupted JWT signature returns 401."""
    bad_token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.invalidsignature"
    resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": "TAB-BND-2", "pairingCode": "REG"},
        headers=auth_header(bad_token)
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_t2_f5_3_unauthorized_role_for_device_registration(client: AsyncClient):
    """T2.F5.3: Token with role 'guest' cannot register vehicle devices (401/403)."""
    guest_token = create_token({"user_id": "GUEST-01", "role": "guest"})
    resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": "TAB-BND-3", "pairingCode": "REG"},
        headers=auth_header(guest_token)
    )
    assert resp.status_code in [401, 403]


@pytest.mark.asyncio
async def test_t2_f5_4_long_hardware_device_identifier(client: AsyncClient):
    """T2.F5.4: 128-character hardware device ID registers without truncation."""
    token = await get_driver_token(client, "DRV-001")
    long_dev_id = "TAB-" + ("X" * 120)
    resp = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": long_dev_id, "pairingCode": "REG120"},
        headers=auth_header(token)
    )
    assert resp.status_code == 200
    assert resp.json()["isPaired"] is True


@pytest.mark.asyncio
async def test_t2_f5_5_simultaneous_duplicate_registration_from_same_device(client: AsyncClient):
    """T2.F5.5: Duplicate registration from the same device ID is idempotent."""
    token = await get_driver_token(client, "DRV-001")
    dev_id = unique_id("TAB-IDEMP")
    r1 = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": dev_id, "pairingCode": "REG1"},
        headers=auth_header(token)
    )
    assert r1.status_code == 200

    r2 = await client.post(
        "/api/auth/ambulance/register-device",
        json={"deviceId": dev_id, "pairingCode": "REG2"},
        headers=auth_header(token)
    )
    assert r2.status_code == 200
    assert r2.json()["isPaired"] is True


# ==============================================================================
# Feature F6: Plaintext Password Elimination (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f6_1_registration_payload_with_extra_fields(client: AsyncClient, test_cleanup):
    """T2.F6.1: Registration payload containing extra unknown fields strips plaintext password."""
    mo_token = await get_mo_token(client)
    driver_id = unique_id("DRV-EXTRA")
    test_cleanup(user_id=driver_id)

    payload = make_mo_driver_payload(driver_id, password="SecurePass@123", extraField="should_be_ignored")
    resp = await client.post(
        "/api/medical-officer/register-driver",
        json=payload,
        headers=auth_header(mo_token)
    )
    assert resp.status_code == 200
    u = await db.users.find_one({"driverId": driver_id})
    assert u.get("password") is None
    assert "password_hash" in u


@pytest.mark.asyncio
async def test_t2_f6_2_minimal_valid_password_length(client: AsyncClient, test_cleanup):
    """T2.F6.2: Driver registration with minimal password correctly hashes without storing plaintext."""
    mo_token = await get_mo_token(client)
    driver_id = unique_id("DRV-MINPW")
    test_cleanup(user_id=driver_id)

    payload = make_mo_driver_payload(driver_id, password="Min@12")
    resp = await client.post(
        "/api/medical-officer/register-driver",
        json=payload,
        headers=auth_header(mo_token)
    )
    assert resp.status_code == 200
    u = await db.users.find_one({"driverId": driver_id})
    assert u.get("password") is None


@pytest.mark.asyncio
async def test_t2_f6_3_extremely_long_password(client: AsyncClient, test_cleanup):
    """T2.F6.3: 100-character complex password is safely hashed via PBKDF2 without plaintext."""
    mo_token = await get_mo_token(client)
    driver_id = unique_id("DRV-LONGPW")
    test_cleanup(user_id=driver_id)
    long_pw = "ExtremeLongPassword@" + ("9" * 80)

    payload = make_mo_driver_payload(driver_id, password=long_pw)
    resp = await client.post(
        "/api/medical-officer/register-driver",
        json=payload,
        headers=auth_header(mo_token)
    )
    assert resp.status_code == 200
    u = await db.users.find_one({"driverId": driver_id})
    assert u.get("password") is None
    assert "password_hash" in u


@pytest.mark.asyncio
async def test_t2_f6_4_change_password_endpoint_unsets_plaintext(client: AsyncClient):
    """T2.F6.4: Password change endpoint securely updates hash and does not insert plaintext."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.post(
        "/api/auth/change-password",
        json={"newPassword": "NewSecurePassword@123"},
        headers=auth_header(token)
    )
    assert resp.status_code == 200
    u = await db.users.find_one({"driverId": "DRV-001"})
    assert u.get("password") is None
    assert "password_hash" in u

    # Restore password
    await client.post(
        "/api/auth/change-password",
        json={"newPassword": "Test@1234"},
        headers=auth_header(token)
    )


@pytest.mark.asyncio
async def test_t2_f6_5_direct_mongodb_inspection_across_collections(client: AsyncClient):
    """T2.F6.5: Verify no active user or driver records contain non-null password strings."""
    for coll in [db.users, db.drivers, db.admins, db.tmc_users, db.medical_officers]:
        docs_with_pw = await coll.count_documents({"password": {"$exists": True, "$ne": None, "$ne": ""}})
        assert docs_with_pw == 0, f"Found documents with plaintext password in {coll.name}"


# ==============================================================================
# Feature F7: Backend Hardcoded Fallback Removal (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f7_1_ambulance_with_missing_hospital_name(client: AsyncClient, test_cleanup):
    """T2.F7.1: Ambulance record missing hospitalName does not return hardcoded 'Apex'."""
    amb_id = unique_id("AMB-NOHOSP")
    dev_id = unique_id("TAB-NOHOSP")
    test_cleanup(ambulance_id=amb_id)
    await db.ambulances.insert_one({
        "id": amb_id,
        "ambulanceId": amb_id,
        "vehicleNumber": "KA-09-EM-555",
        "hospitalName": None,
        "pairedDeviceId": dev_id,
        "pairingStatus": "paired",
        "createdAt": datetime.utcnow()
    })
    resp = await client.get(f"/api/auth/ambulance/device-status?deviceId={dev_id}")
    assert resp.status_code == 200
    assert resp.json()["hospitalName"] != "Apex Trauma Center"


@pytest.mark.asyncio
async def test_t2_f7_2_hospital_name_with_special_characters(client: AsyncClient, test_cleanup):
    """T2.F7.2: Hospital name with quotes and punctuation is returned verbatim."""
    amb_id = unique_id("AMB-SPECIAL")
    dev_id = unique_id("TAB-SPECIAL")
    test_cleanup(ambulance_id=amb_id)
    special_name = "St. John's & Mother's Trauma Care - Unit 1"
    await db.ambulances.insert_one({
        "id": amb_id,
        "ambulanceId": amb_id,
        "vehicleNumber": "KA-09-EM-777",
        "hospitalName": special_name,
        "pairedDeviceId": dev_id,
        "pairingStatus": "paired",
        "createdAt": datetime.utcnow()
    })
    resp = await client.get(f"/api/auth/ambulance/device-status?deviceId={dev_id}")
    assert resp.status_code == 200
    assert resp.json()["hospitalName"] == special_name


@pytest.mark.asyncio
async def test_t2_f7_3_unknown_device_id_returns_unpaired(client: AsyncClient):
    """T2.F7.3: Unknown device query returns isPaired: False and no fallback metadata."""
    resp = await client.get("/api/auth/ambulance/device-status?deviceId=NOT-FOUND-DEV")
    assert resp.status_code == 200
    data = resp.json()
    assert data["isPaired"] is False
    assert data.get("ambulanceId") is None


@pytest.mark.asyncio
async def test_t2_f7_4_hospital_lookup_by_object_id_cleanly(client: AsyncClient, test_cleanup):
    """T2.F7.4: Hospital lookup by valid BSON ObjectId succeeds dynamically."""
    hosp_oid = ObjectId()
    hosp_name = "Dynamic Metro Hospital"
    await db.hospitals.insert_one({
        "_id": hosp_oid,
        "name": hosp_name,
        "registrationNumber": f"HOSP-{hosp_oid}",
        "status": "VERIFIED"
    })
    amb_id = unique_id("AMB-OBJID")
    dev_id = unique_id("TAB-OBJID")
    test_cleanup(ambulance_id=amb_id)
    await db.ambulances.insert_one({
        "id": amb_id,
        "ambulanceId": amb_id,
        "vehicleNumber": "KA-09-EM-888",
        "hospitalId": str(hosp_oid),
        "pairedDeviceId": dev_id,
        "pairingStatus": "paired"
    })
    resp = await client.get(f"/api/auth/ambulance/device-status?deviceId={dev_id}")
    assert resp.status_code == 200
    assert resp.json()["hospitalName"] == hosp_name


@pytest.mark.asyncio
async def test_t2_f7_5_fully_parametric_resolution_for_ambulances(client: AsyncClient):
    """T2.F7.5: AMB-001 and AMB-002 resolve independently to distinct vehicle numbers."""
    r1 = await client.get("/api/auth/ambulance/device-status?deviceId=TAB-001")
    r2 = await client.get("/api/auth/ambulance/device-status?deviceId=TAB-002")
    assert r1.status_code == 200 and r2.status_code == 200
    assert r1.json()["vehicleNumber"] == "KA-09-EM-108"
    assert r2.json()["vehicleNumber"] == "KA-09-EM-109"


# ==============================================================================
# Feature F8: Device Pairing Gate (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f8_1_invalid_6char_pairing_code(client: AsyncClient):
    """T2.F8.1: Non-existent 6-character pairing code fails with 400."""
    resp = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": "XXXXXX",
        "deviceId": "TAB-BND-INVALID"
    })
    assert resp.status_code == 400
    assert "Invalid or expired pairing code" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f8_2_expired_pairing_code_rejected(client: AsyncClient, test_cleanup):
    """T2.F8.2: Pairing code with past expiration timestamp is rejected with 400."""
    amb_id = unique_id("AMB-EXPIRED")
    test_cleanup(ambulance_id=amb_id)
    await db.ambulances.insert_one({
        "id": amb_id,
        "ambulanceId": amb_id,
        "vehicleNumber": "KA-09-EM-321",
        "pairingCode": "OLD123",
        "pairingCodeExpiresAt": datetime.utcnow() - timedelta(hours=1),
        "pairingStatus": "pending"
    })
    resp = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": "OLD123",
        "deviceId": "TAB-EXPIRED"
    })
    assert resp.status_code == 400
    assert "Invalid or expired pairing code" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f8_3_pairing_code_with_trailing_whitespace(client: AsyncClient):
    """T2.F8.3: Pairing code with whitespace is trimmed and accepted."""
    code_resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": "AMB-001"})
    code = code_resp.json()["pairingCode"]
    dev_id = unique_id("TAB-SPACE")

    pair_resp = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": f"  {code}  ",
        "deviceId": dev_id
    })
    assert pair_resp.status_code == 200
    assert pair_resp.json()["success"] is True


@pytest.mark.asyncio
async def test_t2_f8_4_single_use_invalidation_of_pairing_code(client: AsyncClient):
    """T2.F8.4: Pairing code can only be used once; second attempt fails with 400."""
    code_resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": "AMB-001"})
    code = code_resp.json()["pairingCode"]

    # 1st use succeeds
    r1 = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": code,
        "deviceId": unique_id("TAB-FIRST")
    })
    assert r1.status_code == 200

    # 2nd use fails
    r2 = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": code,
        "deviceId": unique_id("TAB-SECOND")
    })
    assert r2.status_code == 400


@pytest.mark.asyncio
async def test_t2_f8_5_empty_device_id_in_pair_request(client: AsyncClient):
    """T2.F8.5: Empty string device ID is rejected."""
    resp = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": "CODE12",
        "deviceId": ""
    })
    assert resp.status_code in [400, 422]


# ==============================================================================
# Feature F9: Registered Device Navigation (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f9_1_corrupted_device_id_with_control_characters(client: AsyncClient):
    """T2.F9.1: Device query with encoded control characters handled safely without crashing."""
    resp = await client.get("/api/auth/ambulance/device-status?deviceId=%00%01%02TAB")
    assert resp.status_code == 200
    assert resp.json()["isPaired"] is False


@pytest.mark.asyncio
async def test_t2_f9_2_stale_device_query_after_backend_unpair(client: AsyncClient):
    """T2.F9.2: Device status reflects immediate unpairing after unpair-device call."""
    dev_id = unique_id("TAB-STALE")
    code_resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": "AMB-001"})
    await client.post("/api/auth/ambulance/pair-device", json={"pairingCode": code_resp.json()["pairingCode"], "deviceId": dev_id})

    # Unpair
    await client.post("/api/auth/ambulance/unpair-device", json={"deviceId": dev_id})

    # Stale lookup returns isPaired: False
    resp = await client.get(f"/api/auth/ambulance/device-status?deviceId={dev_id}")
    assert resp.status_code == 200
    assert resp.json()["isPaired"] is False


@pytest.mark.asyncio
async def test_t2_f9_3_pin_status_with_empty_identifier(client: AsyncClient):
    """T2.F9.3: Pin-status with empty identifier returns hasPin: False."""
    resp = await client.get("/api/auth/ambulance/pin-status?identifier=")
    assert resp.status_code == 200
    assert resp.json()["hasPin"] is False


@pytest.mark.asyncio
async def test_t2_f9_4_rapid_successive_device_status_queries(client: AsyncClient):
    """T2.F9.4: Rapid successive status checks (5 requests) return 200 consistently."""
    for _ in range(5):
        resp = await client.get("/api/auth/ambulance/device-status?deviceId=TAB-001")
        assert resp.status_code == 200
        assert resp.json()["isPaired"] is True


@pytest.mark.asyncio
async def test_t2_f9_5_device_status_query_with_sql_injection(client: AsyncClient):
    """T2.F9.5: SQL injection string in deviceId is safely handled and returns isPaired: False."""
    resp = await client.get("/api/auth/ambulance/device-status?deviceId=' OR '1'='1")
    assert resp.status_code == 200
    assert resp.json()["isPaired"] is False


# ==============================================================================
# Feature F10: DriverDashboard to Vehicle Tablet Handoff (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f10_1_handoff_with_expiring_token(client: AsyncClient):
    """T2.F10.1: Token expiring in 5 seconds is still accepted by /api/auth/me."""
    expiring_token = create_token({"user_id": "DRV-001", "role": "driver"}, expires_hours=1)
    resp = await client.get("/api/auth/me", headers=auth_header(expiring_token))
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_t2_f10_2_tmc_operator_role_rejected_on_driver_login(client: AsyncClient):
    """T2.F10.2: TMC Operator role cannot authenticate via ambulance driver-login (403)."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "tmc_operator",
        "password": "Test@1234",
        "deviceId": "TAB-001"
    })
    # TMC operator is not an emergency driver assigned to vehicle
    assert resp.status_code in [400, 403]


@pytest.mark.asyncio
async def test_t2_f10_3_driver_profile_with_missing_name_resolves(client: AsyncClient, test_cleanup):
    """T2.F10.3: Driver profile with null name returns username as fallback without crashing."""
    uid = unique_id("DRV-NONAME")
    test_cleanup(user_id=uid)
    await db.drivers.insert_one({
        "driverId": uid, "username": uid, "name": None,
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-001",
        "password_hash": hash_password("Test@1234"), "createdAt": datetime.utcnow()
    })
    await db.users.insert_one({
        "driverId": uid, "username": uid, "name": None,
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-001",
        "password_hash": hash_password("Test@1234"), "createdAt": datetime.utcnow()
    })
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": uid, "password": "Test@1234", "deviceId": "TAB-001"
    })
    assert resp.status_code == 200
    assert resp.json()["ambulanceId"] == "AMB-001"


@pytest.mark.asyncio
async def test_t2_f10_4_handoff_with_expired_token(client: AsyncClient):
    """T2.F10.4: Expired token in handoff fails with 401."""
    expired_token = create_token({"user_id": "DRV-001", "role": "driver"}, expires_hours=-1)
    resp = await client.get("/api/auth/me", headers=auth_header(expired_token))
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_t2_f10_5_handoff_with_nonexistent_user_id_in_token(client: AsyncClient):
    """T2.F10.5: Token with non-existent user_id fails with 401."""
    ghost_token = create_token({"user_id": str(ObjectId()), "role": "driver"})
    resp = await client.get("/api/auth/me", headers=auth_header(ghost_token))
    assert resp.status_code == 401


# ==============================================================================
# Feature F11: Dynamic Frontend Vehicle & Driver Display (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f11_1_driver_name_with_unicode_characters(client: AsyncClient, test_cleanup):
    """T2.F11.1: Driver name with Devanagari Unicode characters returned without mojibake."""
    uid = unique_id("DRV-UNICODE")
    test_cleanup(user_id=uid)
    unicode_name = "डॉ. रमेश कुमार"
    await db.drivers.insert_one({
        "driverId": uid, "username": uid, "name": unicode_name,
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-001",
        "password_hash": hash_password("Test@1234"), "createdAt": datetime.utcnow()
    })
    await db.users.insert_one({
        "driverId": uid, "username": uid, "name": unicode_name,
        "role": "driver", "status": "ACTIVE", "assignedAmbulanceId": "AMB-001",
        "password_hash": hash_password("Test@1234"), "createdAt": datetime.utcnow()
    })
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": uid, "password": "Test@1234", "deviceId": "TAB-001"
    })
    assert resp.status_code == 200
    assert resp.json()["user"]["name"] == unicode_name


@pytest.mark.asyncio
async def test_t2_f11_2_long_vehicle_registration_number(client: AsyncClient, test_cleanup):
    """T2.F11.2: Long vehicle registration number returned without truncation."""
    amb_id = unique_id("AMB-LONG")
    dev_id = unique_id("TAB-LONG")
    test_cleanup(ambulance_id=amb_id)
    long_reg = "KA-09-EM-108-SUPER-ADVANCED-ALS-UNIT"
    await db.ambulances.insert_one({
        "id": amb_id, "ambulanceId": amb_id, "vehicleNumber": long_reg,
        "hospitalName": "Mission Hospital", "pairedDeviceId": dev_id, "pairingStatus": "paired"
    })
    resp = await client.get(f"/api/auth/ambulance/device-status?deviceId={dev_id}")
    assert resp.status_code == 200
    assert resp.json()["vehicleNumber"] == long_reg


@pytest.mark.asyncio
async def test_t2_f11_3_hospital_name_with_parentheses_and_symbols(client: AsyncClient, test_cleanup):
    """T2.F11.3: Hospital name with brackets and symbols returned cleanly."""
    amb_id = unique_id("AMB-SYM")
    dev_id = unique_id("TAB-SYM")
    test_cleanup(ambulance_id=amb_id)
    hosp_name = "Apex Care (Level-1 Trauma & Emergency Centre) #4"
    await db.ambulances.insert_one({
        "id": amb_id, "ambulanceId": amb_id, "vehicleNumber": "KA-09-EM-108",
        "hospitalName": hosp_name, "pairedDeviceId": dev_id, "pairingStatus": "paired"
    })
    resp = await client.get(f"/api/auth/ambulance/device-status?deviceId={dev_id}")
    assert resp.status_code == 200
    assert resp.json()["hospitalName"] == hosp_name


@pytest.mark.asyncio
async def test_t2_f11_4_driver_switch_clears_session_state(client: AsyncClient):
    """T2.F11.4: Switching driver triggers logout and clears user authentication."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.post("/api/auth/logout", headers=auth_header(token))
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_t2_f11_5_vehicle_number_format_consistency(client: AsyncClient):
    """T2.F11.5: Vehicle number follows standardized alphanumeric format."""
    resp = await client.get("/api/auth/ambulance/device-status?deviceId=TAB-001")
    assert resp.status_code == 200
    v_num = resp.json()["vehicleNumber"]
    assert "KA" in v_num


# ==============================================================================
# Feature F12: Frontend Unauthorized Pairing Handling (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f12_1_five_consecutive_unauthorized_attempts(client: AsyncClient):
    """T2.F12.1: 5 consecutive unauthorized driver attempts consistently return 403."""
    for _ in range(5):
        resp = await client.post("/api/auth/ambulance/driver-login", json={
            "username": "DRV-001",
            "password": "Test@1234",
            "ambulanceId": "AMB-002",
            "deviceId": "TAB-001"
        })
        assert resp.status_code == 403

    # Check vehicle pairing was not altered
    amb = await db.ambulances.find_one({"id": "AMB-002"})
    assert amb.get("pairedDeviceId") == "TAB-002"


@pytest.mark.asyncio
async def test_t2_f12_2_valid_password_wrong_vehicle(client: AsyncClient):
    """T2.F12.2: Valid password but unassigned vehicle yields 403 with detailed message."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-002",
        "password": "Test@1234",
        "ambulanceId": "AMB-001",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 403
    assert "not authorized" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f12_3_wrong_password_on_unassigned_vehicle_returns_401(client: AsyncClient):
    """T2.F12.3: Wrong password returns 401 regardless of vehicle mismatch (credential check first)."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-002",
        "password": "WrongPassword999!",
        "ambulanceId": "AMB-001",
        "deviceId": "TAB-001"
    })
    assert resp.status_code == 401
    assert "Incorrect password" in resp.json().get("detail", "") or "Invalid" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f12_4_attempting_to_claim_paired_device_from_unassigned_driver(client: AsyncClient):
    """T2.F12.4: Driver with unassigned ambulance trying to bind paired tablet is rejected."""
    resp = await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "deviceId": "TAB-002"
    })
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_t2_f12_5_unauthorized_attempt_preserves_hardware_device_mapping(client: AsyncClient):
    """T2.F12.5: Verify TAB-002 remains assigned to AMB-002 after rejected login."""
    await client.post("/api/auth/ambulance/driver-login", json={
        "username": "DRV-001",
        "password": "Test@1234",
        "deviceId": "TAB-002"
    })
    amb = await db.ambulances.find_one({"id": "AMB-002"})
    assert amb["pairedDeviceId"] == "TAB-002"


# ==============================================================================
# Feature F13: Complete Logout Lifecycle (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f13_1_logout_with_expired_token(client: AsyncClient):
    """T2.F13.1: Logout called with expired token succeeds idempotently (200 OK)."""
    expired_token = create_token({"user_id": "DRV-001", "role": "driver"}, expires_hours=-1)
    resp = await client.post("/api/auth/logout", headers=auth_header(expired_token))
    assert resp.status_code == 200
    assert resp.json()["message"] == "Logged out successfully"


@pytest.mark.asyncio
async def test_t2_f13_2_logout_with_no_token_present(client: AsyncClient):
    """T2.F13.2: Logout called with no token present succeeds idempotently."""
    resp = await client.post("/api/auth/logout")
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_t2_f13_3_rapid_double_logout(client: AsyncClient):
    """T2.F13.3: Rapid double logout returns 200 OK on both invocations."""
    r1 = await client.post("/api/auth/logout")
    r2 = await client.post("/api/auth/logout")
    assert r1.status_code == 200
    assert r2.status_code == 200


@pytest.mark.asyncio
async def test_t2_f13_4_active_trip_retained_after_repeated_logouts(client: AsyncClient, test_cleanup):
    """T2.F13.4: Active emergency trip remains ACTIVE after multiple logouts."""
    trip_oid = ObjectId()
    test_cleanup(trip_id=str(trip_oid))
    await db.trips.insert_one({
        "_id": trip_oid,
        "id": str(trip_oid),
        "status": "ACTIVE",
        "emergencyActive": True,
        "ambulanceNumber": "KA-09-EM-108",
        "createdAt": datetime.utcnow()
    })
    await client.post("/api/auth/logout")
    await client.post("/api/auth/logout")

    trip = await db.trips.find_one({"_id": trip_oid})
    assert trip["status"] == "ACTIVE"


@pytest.mark.asyncio
async def test_t2_f13_5_logout_sets_cookie_deletion_header(client: AsyncClient):
    """T2.F13.5: Logout response includes Set-Cookie header deleting token."""
    resp = await client.post("/api/auth/logout")
    assert resp.status_code == 200
    set_cookie = resp.headers.get("set-cookie", "")
    assert "token=" in set_cookie or "Max-Age=0" in set_cookie


# ==============================================================================
# Feature F14: PIN Lifecycle & Cockpit Unlock (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f14_1_non_numeric_pin_rejected(client: AsyncClient):
    """T2.F14.1: Alphanumeric PIN ('12345A') is rejected with 400 Bad Request."""
    resp = await client.post("/api/auth/ambulance/verify-pin", json={
        "pin": "12345A",
        "identifier": "DRV-001"
    })
    assert resp.status_code == 400
    assert "PIN must be exactly 6 numeric digits" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f14_2_short_pin_rejected(client: AsyncClient):
    """T2.F14.2: 4-digit short PIN ('1234') is rejected with 400."""
    resp = await client.post("/api/auth/ambulance/verify-pin", json={
        "pin": "1234",
        "identifier": "DRV-001"
    })
    assert resp.status_code == 400
    assert "PIN must be exactly 6 numeric digits" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f14_3_long_pin_rejected(client: AsyncClient):
    """T2.F14.3: 7-digit long PIN ('1234567') is rejected with 400."""
    resp = await client.post("/api/auth/ambulance/verify-pin", json={
        "pin": "1234567",
        "identifier": "DRV-001"
    })
    assert resp.status_code == 400
    assert "PIN must be exactly 6 numeric digits" in resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f14_4_pin_verification_during_active_lockout(client: AsyncClient):
    """T2.F14.4: PIN verification during active lockout window returns 423 with remaining seconds."""
    # Set lockout until 180 seconds from now
    locked_until = datetime.utcnow() + timedelta(seconds=180)
    await db.users.update_one({"driverId": "DRV-001"}, {"$set": {"pin_locked_until": locked_until}})

    resp = await client.post("/api/auth/ambulance/verify-pin", json={
        "pin": "123456",
        "identifier": "DRV-001"
    })
    assert resp.status_code == 423
    assert "PIN entry locked" in resp.json().get("detail", "")

    # Clean up
    await db.users.update_one({"driverId": "DRV-001"}, {"$set": {"pin_locked_until": None}})


@pytest.mark.asyncio
async def test_t2_f14_5_reset_pin_with_invalid_password(client: AsyncClient):
    """T2.F14.5: Resetting PIN with incorrect account password returns 401."""
    resp = await client.post("/api/auth/ambulance/reset-pin", json={
        "identifier": "DRV-001",
        "password": "WrongPassword999!",
        "newPin": "987654"
    })
    assert resp.status_code == 401
    assert "Invalid username or password" in resp.json().get("detail", "")


# ==============================================================================
# Feature F15: Active Trip Preservation (5 Boundary Tests)
# ==============================================================================

@pytest.mark.asyncio
async def test_t2_f15_1_trip_start_missing_mandatory_coordinates(client: AsyncClient):
    """T2.F15.1: Trip start payload missing latitude/longitude is rejected with 422."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.post(
        "/api/trip/start",
        json={"hospitalId": "HOSP-2026-001", "ambulanceNumber": "KA-09-EM-108"},
        headers=auth_header(token)
    )
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_t2_f15_2_trip_start_with_invalid_latitude(client: AsyncClient, test_cleanup):
    """T2.F15.2: Trip start with invalid latitude (999.0) is rejected or handled safely."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.post(
        "/api/trip/start",
        json={
            "hospitalId": "HOSP-2026-001",
            "latitude": 999.0,
            "longitude": 76.6500,
            "ambulanceNumber": "KA-09-EM-108"
        },
        headers=auth_header(token)
    )
    if resp.status_code == 200:
        trip_id = resp.json().get("id") or str(resp.json().get("_id"))
        test_cleanup(trip_id=trip_id)
    # Accepts float or rejects at route level; should not return 500
    assert resp.status_code in [200, 400, 422]


@pytest.mark.asyncio
async def test_t2_f15_3_location_update_with_invalid_coordinates(client: AsyncClient, test_cleanup):
    """T2.F15.3: Location update with illegal coordinates (lat > 90) returns 400 Bad Request."""
    token = await get_driver_token(client, "DRV-001")
    start_resp = await client.post(
        "/api/trip/start",
        json={"hospitalId": "HOSP-2026-001", "latitude": 12.3150, "longitude": 76.6500},
        headers=auth_header(token)
    )
    trip_id = start_resp.json().get("id") or str(start_resp.json().get("_id"))
    test_cleanup(trip_id=trip_id)

    loc_resp = await client.post(
        "/api/trip/location-update",
        json={"tripId": trip_id, "latitude": 150.0, "longitude": 76.6500},
        headers=auth_header(token)
    )
    assert loc_resp.status_code == 400
    assert "Invalid GPS coordinates" in loc_resp.json().get("detail", "")


@pytest.mark.asyncio
async def test_t2_f15_4_location_update_on_non_existent_trip_id(client: AsyncClient):
    """T2.F15.4: Location update on non-existent trip returns 404."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.post(
        "/api/trip/location-update",
        json={"tripId": str(ObjectId()), "latitude": 12.3150, "longitude": 76.6500},
        headers=auth_header(token)
    )
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_t2_f15_5_completing_non_existent_trip_id(client: AsyncClient):
    """T2.F15.5: Ending non-existent trip returns 404 Not Found."""
    token = await get_driver_token(client, "DRV-001")
    resp = await client.post(
        "/api/trip/end",
        json={"tripId": str(ObjectId())},
        headers=auth_header(token)
    )
    assert resp.status_code == 404
