# -*- coding: utf-8 -*-
"""Shared helper utilities and factories for PulseCorridorEx E2E Test Suite."""

import uuid
from typing import Dict, Any, Optional
from httpx import AsyncClient
from app.utils.security import create_token


def unique_id(prefix: str = "TEST") -> str:
    """Generate a unique identifier for test isolation."""
    return f"{prefix}-{uuid.uuid4().hex[:8].upper()}"


def auth_header(token: str) -> Dict[str, str]:
    """Generate standard Bearer Authorization header."""
    return {"Authorization": f"Bearer {token}"}


def make_mo_driver_payload(driver_id: str, password: str = "SecurePass@123", ambulance_id: str = "AMB-001", **kwargs) -> Dict[str, Any]:
    """Generate valid payload conforming to MODriverRegistrationSchema."""
    payload = {
        "name": f"Pilot {driver_id}",
        "mobileNumber": "+919876543210",
        "email": f"{driver_id.lower()}@greencorridor.com",
        "address": "123 Emergency Lane, Mysore",
        "licenseNumber": f"KA-09-{driver_id}",
        "licenseExpiry": "2030-12-31",
        "drivingExperience": "5 years",
        "employmentId": f"EMP-{driver_id}",
        "driverId": driver_id,
        "ambulanceId": ambulance_id,
        "password": password
    }
    payload.update(kwargs)
    return payload


async def login_user(client: AsyncClient, username: str, password: str = "Test@1234", role: Optional[str] = None) -> Dict[str, Any]:
    """Perform login and return full JSON response."""
    payload: Dict[str, Any] = {"username": username, "password": password}
    if role:
        payload["role"] = role
    resp = await client.post("/api/auth/login", json=payload)
    return {"status_code": resp.status_code, "data": resp.json() if resp.status_code < 500 else resp.text}


async def get_auth_token(client: AsyncClient, username: str, password: str = "Test@1234", role: Optional[str] = None) -> str:
    """Helper to authenticate and return JWT token."""
    res = await login_user(client, username, password, role)
    if res["status_code"] == 200 and isinstance(res["data"], dict):
        return res["data"].get("token", "")
    return ""


async def get_driver_token(client: AsyncClient, driver_id: str = "DRV-001", password: str = "Test@1234") -> str:
    """Get valid JWT token for an emergency driver."""
    return await get_auth_token(client, driver_id, password, role="driver")


async def get_mo_token(client: AsyncClient, username: str = "medical_officer", password: str = "Test@1234") -> str:
    """Get valid JWT token for a Medical Officer."""
    return await get_auth_token(client, username, password, role="medical-officer")


async def get_admin_token(client: AsyncClient, username: str = "admin", password: str = "Test@1234") -> str:
    """Get valid JWT token for System Admin."""
    return await get_auth_token(client, username, password, role="admin")


async def generate_and_pair_device(client: AsyncClient, ambulance_id: str, device_id: str) -> Dict[str, Any]:
    """Helper to generate pairing code and pair device in one step."""
    code_resp = await client.post("/api/auth/ambulance/generate-pairing-code", json={"ambulanceId": ambulance_id})
    if code_resp.status_code != 200:
        return {"paired": False, "error": code_resp.text}
    code = code_resp.json().get("pairingCode")

    pair_resp = await client.post("/api/auth/ambulance/pair-device", json={
        "pairingCode": code,
        "deviceId": device_id,
        "deviceName": f"Tablet for {ambulance_id}"
    })
    return {
        "paired": pair_resp.status_code == 200,
        "code": code,
        "data": pair_resp.json() if pair_resp.status_code == 200 else pair_resp.text
    }
