# -*- coding: utf-8 -*-
"""Regression & unit tests for Green Corridor Gap Analysis implementations."""

from datetime import datetime, timedelta
import re
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from httpx import ASGITransport, AsyncClient

import app.health_routes as health_mod
import app.junction_routes as junction_mod
import app.main as main_mod
import app.maps.map_routes as map_mod
import app.operations_routes as ops_mod
import app.services.system_health_service as shs_mod
from app.utils.security import create_token


def _matches_filter(doc: dict, flt: dict | None) -> bool:
    if not flt:
        return True
    for key, expected in flt.items():
        if key == "$or":
            if not any(_matches_filter(doc, sub) for sub in expected):
                return False
            continue
        val = doc.get(key)
        if isinstance(expected, dict):
            if "$in" in expected:
                if val not in expected["$in"]:
                    return False
            if "$regex" in expected:
                pattern = expected["$regex"]
                flags = re.IGNORECASE if "i" in expected.get("$options", "") else 0
                if isinstance(val, list):
                    if not any(re.search(pattern, str(item), flags) for item in val):
                        return False
                elif not re.search(pattern, str(val or ""), flags):
                    return False
        else:
            if val != expected:
                return False
    return True


class InMemoryCollection:
    def __init__(self, initial=None):
        self.docs: list[dict] = list(initial or [])

    async def insert_one(self, doc: dict):
        copy = dict(doc)
        copy.setdefault("_id", f"id_{len(self.docs) + 1}")
        self.docs.append(copy)
        res = MagicMock()
        res.inserted_id = copy["_id"]
        return res

    async def find_one(self, flt=None):
        for doc in reversed(self.docs):
            if _matches_filter(doc, flt):
                return dict(doc)
        return None

    async def update_one(self, flt: dict, update: dict, upsert: bool = False):
        for doc in self.docs:
            if _matches_filter(doc, flt):
                if "$set" in update:
                    doc.update(update["$set"])
                if "$inc" in update:
                    for k, v in update["$inc"].items():
                        doc[k] = doc.get(k, 0) + v
                return MagicMock(modified_count=1)
        if upsert:
            new_doc = dict(flt)
            new_doc.update(update.get("$set", {}))
            await self.insert_one(new_doc)
            return MagicMock(modified_count=1)
        return MagicMock(modified_count=0)

    async def update_many(self, flt: dict, update: dict):
        count = 0
        for doc in self.docs:
            if _matches_filter(doc, flt):
                if "$set" in update:
                    doc.update(update["$set"])
                count += 1
        return MagicMock(modified_count=count)

    def find(self, flt=None):
        matched = [dict(d) for d in self.docs if _matches_filter(d, flt)]
        coll_cursor = _InMemoryCursor(matched)
        return coll_cursor


class _InMemoryCursor:
    def __init__(self, items: list[dict]):
        self._items = items
        self._limit = None

    def sort(self, field: str, direction: int = 1):
        def _sort_key(d):
            val = d.get(field)
            return (val is None, str(val or ""))

        self._items.sort(key=_sort_key, reverse=(direction == -1))
        return self

    def limit(self, n: int):
        self._limit = n
        return self

    async def to_list(self, length: int = 100):
        cap = self._limit if self._limit is not None else length
        return [dict(d) for d in self._items[:cap]]


@pytest.fixture
def mock_db(monkeypatch):
    fake_db = SimpleNamespace(
        trips=InMemoryCollection(),
        ambulances=InMemoryCollection(),
        junctions=InMemoryCollection(),
        junction_reservations=InMemoryCollection(),
        signal_events=InMemoryCollection(),
        hardware_commands=InMemoryCollection(),
        incidents=InMemoryCollection(),
        road_incidents=InMemoryCollection(),
        trip_timelines=InMemoryCollection(),
        audit_logs=InMemoryCollection(),
    )
    for mod in (main_mod, health_mod, junction_mod, map_mod, ops_mod, shs_mod):
        monkeypatch.setattr(mod, "db", fake_db)
    shs_mod.SystemHealthService._ambulance_health.clear()
    shs_mod.SystemHealthService._junction_health.clear()
    junction_mod._device_seq_cache.clear()
    map_mod._INCIDENTS_CACHE.clear()
    return fake_db


def _auth_header(role: str, user_id: str = "test-user") -> dict[str, str]:
    token = create_token({"user_id": user_id, "role": role})
    return {"Authorization": f"Bearer {token}"}


def test_is_valid_hardware_gps_rejects_unfixed_and_legacy_nyc():
    assert main_mod._is_valid_hardware_gps(12.2958, 76.6394, gps_fix=True) is True
    assert main_mod._is_valid_hardware_gps(12.2958, 76.6394, gps_fix=False) is False
    assert main_mod._is_valid_hardware_gps(40.7128, -74.0060, gps_fix=True) is False
    assert main_mod._is_valid_hardware_gps(0.0, 0.0, gps_fix=True) is False
    assert main_mod._is_valid_hardware_gps(95.0, 76.6, gps_fix=True) is False
    assert main_mod._is_valid_hardware_gps(None, 76.6) is False


@pytest.mark.asyncio
async def test_resolve_trip_for_hardware_isolates_multiple_ambulances(mock_db):
    await mock_db.trips.insert_one({
        "_id": "T-1",
        "status": "ACTIVE",
        "ambulanceNumber": "KA-09-G-0001",
        "hardwareDeviceId": "ESP32-AMB-001",
    })
    await mock_db.trips.insert_one({
        "_id": "T-2",
        "status": "ACTIVE",
        "ambulanceNumber": "KA-09-G-0002",
    })

    matched = await main_mod._resolve_trip_for_hardware("ESP32-AMB-001")
    assert matched is not None
    assert matched["_id"] == "T-1"

    # With 2 active trips, an unknown unbound unit must NOT hijack T-2
    unmatched = await main_mod._resolve_trip_for_hardware("ESP32-UNKNOWN")
    assert unmatched is None

    # When only 1 unbound trip remains, single-ambulance demo fallback applies
    await mock_db.trips.update_one({"_id": "T-1"}, {"$set": {"status": "COMPLETED"}})
    sole = await main_mod._resolve_trip_for_hardware("ESP32-DEMO")
    assert sole is not None
    assert sole["_id"] == "T-2"


@pytest.mark.asyncio
async def test_health_incident_rbac_blocks_driver_allows_tmc(mock_db):
    await mock_db.incidents.insert_one({
        "incident_id": "INC-101",
        "type": "LORA_COMMUNICATION_FAILURE",
        "severity": "HIGH",
        "status": "OPEN",
        "source": "Junction:J-1",
        "description": "LoRa timeout",
        "timestamp": datetime.utcnow().isoformat(),
    })

    transport = ASGITransport(app=main_mod.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        driver_resp = await client.post(
            "/api/health/incidents/INC-101/acknowledge",
            headers=_auth_header("driver", "drv-1"),
        )
        assert driver_resp.status_code == 403

        tmc_resp = await client.post(
            "/api/health/incidents/INC-101/acknowledge",
            headers=_auth_header("tmc-operator", "tmc-1"),
        )
        assert tmc_resp.status_code == 200
        assert tmc_resp.json()["new_status"] == "ACKNOWLEDGED"

        resolve_resp = await client.post(
            "/api/health/incidents/INC-101/resolve",
            headers=_auth_header("tmc-operator", "tmc-1"),
            json={"resolved_by": "TMC Lead", "resolution_notes": "LoRa link restored"},
        )
        assert resolve_resp.status_code == 200
        assert resolve_resp.json()["incident"]["status"] == "RESOLVED"


@pytest.mark.asyncio
async def test_watchdog_auto_cancels_stale_trip_and_detects_lora_timeout(mock_db):
    old_dt = datetime.utcnow() - timedelta(seconds=shs_mod.STALE_TRIP_AUTO_CANCEL_SEC + 120)
    await mock_db.ambulances.insert_one({
        "vehicleNumber": "KA-09-G-9999",
        "status": "On Emergency",
    })
    await mock_db.trips.insert_one({
        "_id": "TRIP-STALE",
        "status": "ACTIVE",
        "ambulanceNumber": "KA-09-G-9999",
        "emergencyActive": True,
        "startedAt": old_dt,
        "updatedAt": old_dt,
    })
    await mock_db.junction_reservations.insert_one({
        "trip_id": "TRIP-STALE",
        "junction_id": "J-1",
        "status": "RESERVED",
    })
    await mock_db.hardware_commands.insert_one({
        "command_id": "CMD-1",
        "junction_id": "J-1",
        "command": "PREEMPT_NORTH",
        "status": "DISPATCHED_QUEUED",
        "dispatched_at": (datetime.utcnow() - timedelta(seconds=shs_mod.LORA_ACK_TIMEOUT + 15)).isoformat(),
    })

    await shs_mod.SystemHealthService.run_health_watchdog()

    trip = await mock_db.trips.find_one({"_id": "TRIP-STALE"})
    assert trip["status"] == "CANCELLED"
    assert trip["completionReason"] == "AUTO_CANCELLED_TIMEOUT"

    amb = await mock_db.ambulances.find_one({"vehicleNumber": "KA-09-G-9999"})
    assert amb["status"] == "Available"

    res = await mock_db.junction_reservations.find_one({"trip_id": "TRIP-STALE"})
    assert res["status"] == "RELEASED"

    cmd = await mock_db.hardware_commands.find_one({"command_id": "CMD-1"})
    assert cmd["status"] == "ACK_TIMEOUT"

    inc = await mock_db.incidents.find_one({"type": "LORA_COMMUNICATION_FAILURE"})
    assert inc is not None
    assert inc["junction_id"] == "J-1"


@pytest.mark.asyncio
async def test_junction_activation_history_and_road_incidents_and_analytics(mock_db):
    now = datetime.utcnow()
    await mock_db.junctions.insert_one({
        "junction_id": "J-1",
        "name": "Metropole Circle",
        "status": "ONLINE",
    })
    await mock_db.signal_events.insert_one({
        "junctionId": "J-1",
        "state": "EMERGENCY_ACTIVE",
        "approach": "north",
        "tripId": "T-10",
        "ambulanceId": "KA-09-G-1001",
        "timestamp": now,
    })
    await mock_db.signal_events.insert_one({
        "junctionId": "J-1",
        "state": "NORMAL",
        "approach": "north",
        "tripId": "T-10",
        "ambulanceId": "KA-09-G-1001",
        "timestamp": now + timedelta(seconds=30),
    })
    # Completed trip WITH baseline ETA -> counts toward verified time saved (15 - 10 = 5 min)
    await mock_db.trips.insert_one({
        "_id": "T-10",
        "status": "COMPLETED",
        "ambulanceNumber": "KA-09-G-1001",
        "emergencyActive": True,
        "route": {"distanceKm": 5.0, "etaMin": 15.0},
        "startedAt": now - timedelta(minutes=10),
        "completedAt": now,
    })
    # Completed trip WITHOUT baseline ETA -> counts toward avg travel time, NOT verified time saved
    await mock_db.trips.insert_one({
        "_id": "T-11",
        "status": "COMPLETED",
        "ambulanceNumber": "KA-09-G-1002",
        "totalDistanceKm": 3.0,
        "startedAt": now - timedelta(minutes=6),
        "completedAt": now,
    })

    transport = ASGITransport(app=main_mod.app)
    headers = _auth_header("tmc-operator", "tmc-ops")
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        hist_resp = await client.get("/api/junctions/history/activations?junction_id=J-1", headers=headers)
        assert hist_resp.status_code == 200
        hist_data = hist_resp.json()
        assert hist_data["count"] == 2
        assert len(hist_data["history"]) == 2

        create_road = await client.post(
            "/api/map/road-incidents",
            headers=headers,
            json={
                "type": "Road Blockage",
                "severity": "Severe / Blocking",
                "latitude": 12.301,
                "longitude": 76.645,
                "roadName": "Irwin Road",
                "description": "Fallen tree blocking eastbound lane",
            },
        )
        assert create_road.status_code == 200
        inc_id = create_road.json()["incident"]["incidentId"]

        list_active = await client.get("/api/map/road-incidents?status=ACTIVE", headers=headers)
        assert list_active.status_code == 200
        assert any(i["incidentId"] == inc_id for i in list_active.json())

        resolve_road = await client.patch(f"/api/map/road-incidents/{inc_id}/resolve", headers=headers)
        assert resolve_road.status_code == 200
        assert resolve_road.json()["status"] == "RESOLVED"

        analytics_resp = await client.get("/api/reports/analytics", headers=headers)
        assert analytics_resp.status_code == 200
        data = analytics_resp.json()
        summary = data["summary"]
        assert summary["totalTrips"] == 2
        assert summary["completedTrips"] == 2
        assert summary["avgTravelTimeMin"] == 8.0
        assert summary["verifiedTimeSavedSampleCount"] == 1
        assert summary["totalEstimatedTimeSavedMin"] == 5.0
        assert summary["avgTimeSavedPerTripMin"] == 5.0
        assert data["junctionStats"][0]["activations"] == 1
        assert data["junctionStats"][0]["restorations"] == 1


@pytest.mark.asyncio
async def test_security_headers_body_limit_and_health_readiness(mock_db):
    async def _ok_ping(cmd):
        assert cmd == "ping"
        return {"ok": 1}

    mock_db.command = _ok_ping

    transport = ASGITransport(app=main_mod.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        ok_resp = await client.get("/health")
        assert ok_resp.status_code == 200
        assert ok_resp.json()["status"] == "healthy"
        assert ok_resp.headers.get("x-content-type-options") == "nosniff"
        assert ok_resp.headers.get("x-frame-options") == "DENY"
        assert ok_resp.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
        assert ok_resp.headers.get("x-process-time-ms") is not None

        too_large = await client.post(
            "/api/trip/emergency-command",
            headers={"content-length": str(main_mod.MAX_REQUEST_BODY_BYTES + 100)},
            json={"ambulance_id": "AMB001", "emergency": True},
        )
        assert too_large.status_code == 413

        async def _fail_ping(_cmd):
            raise RuntimeError("Mongo unreachable")

        mock_db.command = _fail_ping
        degraded_resp = await client.get("/health")
        assert degraded_resp.status_code == 503
        assert degraded_resp.json()["status"] == "degraded"


@pytest.mark.asyncio
async def test_telemetry_accepts_esp32_reboot_and_syncs_all_four_lights(mock_db):
    from app.models.junction_schema import HardwareTelemetryIn

    await mock_db.junctions.insert_one({
        "junction_id": "001",
        "name": "Mysuru Junction",
        "hardware_device_id": "ESP32-MASTER-001",
        "last_sequence_num": 40,
        "status": "OFFLINE",
    })

    # After ESP32 reboot, sequence restarts at 1 (<= 25) even though last_seq was 40 <= 50
    res = await junction_mod.ingest_hardware_telemetry(HardwareTelemetryIn(
        junction_id="001",
        hardware_device_id="ESP32-MASTER-001",
        sequence_num=1,
        operating_mode="EMERGENCY_PREEMPTION",
        reported_states={
            "north": {"red": False, "yellow": False, "green": True, "blue": True},
            "east": {"red": True, "yellow": False, "green": False, "blue": True},
            "south": {"red": True, "yellow": False, "green": False, "blue": True},
            "west": {"red": True, "yellow": False, "green": False, "blue": True},
        },
        device_health={"rssi_dbm": -58, "hardware_fault": False},
    ))

    assert res["status"] == "ACCEPTED"
    j = await mock_db.junctions.find_one({"junction_id": "001"})
    assert j is not None
    assert j["status"] == "EMERGENCY"
    assert j["reported_states"]["north"]["green"] is True
    assert j["reported_states"]["north"]["blue"] is True
    assert j["reported_states"]["east"]["red"] is True
    assert j["last_sequence_num"] == 1


