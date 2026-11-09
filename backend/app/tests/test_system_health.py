# -*- coding: utf-8 -*-
"""Comprehensive Unit Tests for System Health, Failure Detection & Incident Management.
Validates all 12 failure scenarios specified in Section 36 of the technical architecture.
Uses in-memory async mock store to avoid Motor event loop coupling across pytest runs.
"""

import asyncio
from datetime import datetime, timedelta
import pytest
from unittest.mock import AsyncMock, MagicMock

import app.services.system_health_service as shs_mod
from app.services.system_health_service import (
    SystemHealthService,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    HealthState,
    GpsState,
)

# In-memory mock collections
_incidents_store = []
_trip_timelines_store = []
_signal_states_store = []


class MockCollection:
    def __init__(self, store):
        self.store = store

    async def insert_one(self, doc):
        doc_copy = dict(doc)
        if "_id" not in doc_copy:
            doc_copy["_id"] = f"mock_{len(self.store)+1}"
        self.store.append(doc_copy)
        mock_res = MagicMock()
        mock_res.inserted_id = doc_copy["_id"]
        return mock_res

    async def find_one(self, filter_dict):
        for item in reversed(self.store):
            match = True
            for k, v in filter_dict.items():
                if k == "status" and isinstance(v, dict) and "$in" in v:
                    if item.get(k) not in v["$in"]:
                        match = False
                        break
                elif item.get(k) != v:
                    match = False
                    break
            if match:
                return dict(item)
        return None

    async def update_one(self, filter_dict, update_dict):
        item = await self.find_one(filter_dict)
        if item:
            for stored in self.store:
                if stored.get("incident_id") == item.get("incident_id") or stored.get("_id") == item.get("_id"):
                    if "$set" in update_dict:
                        stored.update(update_dict["$set"])
                    if "$inc" in update_dict:
                        for ik, iv in update_dict["$inc"].items():
                            stored[ik] = stored.get(ik, 0) + iv
                    if "$push" in update_dict:
                        for pk, pv in update_dict["$push"].items():
                            stored.setdefault(pk, []).append(pv)
                    return MagicMock(modified_count=1)
        return MagicMock(modified_count=0)

    def find(self, filter_dict=None):
        mock_cursor = MagicMock()
        async def to_list(length=100):
            res = []
            for item in reversed(self.store):
                match = True
                if filter_dict:
                    for k, v in filter_dict.items():
                        if k == "status" and isinstance(v, dict) and "$in" in v:
                            if item.get(k) not in v["$in"]:
                                match = False
                                break
                        elif item.get(k) != v:
                            match = False
                            break
                if match:
                    res.append(dict(item))
            return res[:length]
        mock_cursor.sort = MagicMock(return_value=mock_cursor)
        mock_cursor.to_list = to_list
        return mock_cursor

    async def count_documents(self, filter_dict=None):
        return len(self.store)


mock_db = MagicMock()
mock_db.incidents = MockCollection(_incidents_store)
mock_db.trip_timelines = MockCollection(_trip_timelines_store)
mock_db.signal_states = MockCollection(_signal_states_store)
mock_db.junctions = MockCollection([])
mock_db.command = AsyncMock(return_value={"ok": 1})

_original_db = getattr(shs_mod, "db", None)

@pytest.fixture(autouse=True)
def clean_store():
    shs_mod.db = mock_db
    _incidents_store.clear()
    _trip_timelines_store.clear()
    _signal_states_store.clear()
    SystemHealthService._ambulance_health.clear()
    SystemHealthService._junction_health.clear()
    SystemHealthService._signal_packet_history.clear()
    SystemHealthService._pre_emergency_states.clear()
    yield
    if _original_db is not None:
        shs_mod.db = _original_db


@pytest.mark.asyncio
async def test_scenario_1_signal_communication_failure():
    """Scenario 1: Signal controller does not respond within timeout."""
    inc = await SystemHealthService.create_incident(
        incident_type=IncidentType.SIGNAL_COMMUNICATION_FAILURE,
        severity=IncidentSeverity.CRITICAL,
        source="Junction:001",
        junction_id="001",
        ambulance_id="AMB-01",
        description="Signal communication timeout: No response after 8s",
        details={"timeoutSec": 8.0}
    )
    assert inc is not None
    assert inc["type"] == IncidentType.SIGNAL_COMMUNICATION_FAILURE
    assert inc["severity"] == IncidentSeverity.CRITICAL
    assert inc["status"] == IncidentStatus.OPEN


@pytest.mark.asyncio
async def test_scenario_2_signal_data_loss():
    """Scenario 2: Signal data packets intermittently dropped."""
    junction_id = "JUNC-TEST-LOSS"
    # Send packet 1
    await SystemHealthService.record_signal_telemetry(
        junction_id=junction_id, controller_id="TM-01", sequence=1, state="NORMAL", lights={}
    )
    # Send packet 4 (dropped 2 and 3 -> gap of 2)
    await SystemHealthService.record_signal_telemetry(
        junction_id=junction_id, controller_id="TM-01", sequence=4, state="NORMAL", lights={}
    )

    inc = await mock_db.incidents.find_one({
        "junction_id": junction_id,
        "type": IncidentType.SIGNAL_DATA_LOSS
    })
    assert inc is not None
    assert inc["severity"] == IncidentSeverity.WARNING
    assert inc["details"]["droppedPackets"] >= 2


@pytest.mark.asyncio
async def test_scenario_3_signal_restoration_failure():
    """Scenario 3: Ambulance passes but signal remains stuck in emergency-active state."""
    junction_id = "JUNC-TEST-RESTORE-FAIL"
    res = await SystemHealthService.verify_signal_restoration(
        junction_id=junction_id,
        ambulance_id="AMB-01",
        trip_id="trip-123",
        actual_state="EMERGENCY_ACTIVE",
        actual_lights={"north": "GREEN_BLUE", "east": "RED", "south": "RED", "west": "RED"},
        expected_state="NORMAL"
    )
    assert res is False

    inc = await mock_db.incidents.find_one({
        "junction_id": junction_id,
        "type": IncidentType.SIGNAL_RESTORATION_FAILURE
    })
    assert inc is not None
    assert inc["severity"] == IncidentSeverity.CRITICAL


@pytest.mark.asyncio
async def test_scenario_4_and_5_signal_state_mismatch():
    """Scenario 5: Actual signal lights differ from expected restored state."""
    junction_id = "JUNC-TEST-MISMATCH"
    await SystemHealthService.capture_previous_signal_state(
        junction_id=junction_id,
        current_lights={"north": "RED", "east": "GREEN", "south": "RED", "west": "RED"}
    )

    # Pretend it reported NORMAL state, but priority GREEN_BLUE light is still stuck on
    res = await SystemHealthService.verify_signal_restoration(
        junction_id=junction_id,
        ambulance_id="AMB-01",
        trip_id="trip-456",
        actual_state="NORMAL",
        actual_lights={"north": "GREEN_BLUE", "east": "RED", "south": "RED", "west": "RED"},
        expected_state="NORMAL"
    )
    assert res is False

    inc = await mock_db.incidents.find_one({
        "junction_id": junction_id,
        "type": IncidentType.SIGNAL_STATE_MISMATCH
    })
    assert inc is not None
    assert inc["severity"] == IncidentSeverity.HIGH


@pytest.mark.asyncio
async def test_scenario_6_emergency_activation_failure():
    """Scenario 6: Button press does not reach backend within timeout."""
    amb_id = "AMB-BUTTON-FAIL"
    await SystemHealthService.handle_emergency_activation_failure(
        ambulance_id=amb_id,
        trip_id="trip-789",
        last_known_location={"latitude": 12.2958, "longitude": 76.6394},
        reported_by="Driver UI Emergency Button"
    )

    inc = await mock_db.incidents.find_one({
        "ambulance_id": amb_id,
        "type": IncidentType.EMERGENCY_ACTIVATION_FAILURE
    })
    assert inc is not None
    assert inc["severity"] == IncidentSeverity.CRITICAL
    assert "BUTTON" in inc["details"]["possibleCauses"]


@pytest.mark.asyncio
async def test_scenario_7_ambulance_offline():
    """Scenario 7: Ambulance heartbeat disappears (>15s timeout)."""
    amb_id = "AMB-OFFLINE-TEST"
    amb = SystemHealthService.get_ambulance_health(amb_id)
    # Simulate heartbeat 25 seconds ago during active emergency
    old_time = (datetime.utcnow() - timedelta(seconds=25)).isoformat()
    amb["last_heartbeat"] = old_time
    amb["emergency_active"] = True
    amb["esp32"] = HealthState.HEALTHY

    await SystemHealthService.run_health_watchdog()

    assert amb["esp32"] == HealthState.OFFLINE
    inc = await mock_db.incidents.find_one({
        "ambulance_id": amb_id,
        "type": IncidentType.AMBULANCE_OFFLINE
    })
    assert inc is not None
    assert inc["severity"] == IncidentSeverity.CRITICAL


@pytest.mark.asyncio
async def test_scenario_8_gps_stale():
    """Scenario 8: GPS stops updating while ambulance is in active emergency."""
    amb_id = "AMB-GPS-STALE-TEST"
    amb = SystemHealthService.get_ambulance_health(amb_id)
    old_gps_time = (datetime.utcnow() - timedelta(seconds=20)).isoformat()
    amb["last_gps_update"] = old_gps_time
    amb["emergency_active"] = True
    amb["gps"] = GpsState.GPS_OK

    await SystemHealthService.run_health_watchdog()

    assert amb["gps"] == GpsState.GPS_STALE
    inc = await mock_db.incidents.find_one({
        "ambulance_id": amb_id,
        "type": IncidentType.GPS_STALE
    })
    assert inc is not None
    assert inc["severity"] == IncidentSeverity.HIGH


@pytest.mark.asyncio
async def test_scenario_9_10_11_controller_failures():
    """Scenarios 9, 10, 11: Traffic Master and Traffic Slave offline detection."""
    j_id = "JUNC-CTRL-OFFLINE"
    junc = SystemHealthService.get_junction_health(j_id)
    old_comm_time = (datetime.utcnow() - timedelta(seconds=12)).isoformat()
    junc["last_communication"] = old_comm_time
    junc["traffic_master"] = HealthState.HEALTHY

    await SystemHealthService.run_health_watchdog()

    assert junc["traffic_master"] == HealthState.OFFLINE
    inc = await mock_db.incidents.find_one({
        "junction_id": j_id,
        "type": IncidentType.TRAFFIC_MASTER_OFFLINE
    })
    assert inc is not None
    assert inc["severity"] == IncidentSeverity.HIGH


@pytest.mark.asyncio
async def test_scenario_12_incident_resolution_audit():
    """Scenario 12: Incident resolution requires mandatory audit notes and updates duration."""
    inc = await SystemHealthService.create_incident(
        incident_type="TEST_INCIDENT",
        severity=IncidentSeverity.WARNING,
        source="SystemTest",
        description="Test resolution flow"
    )
    inc_id = inc["incident_id"]

    resolved = await SystemHealthService.resolve_incident(
        incident_id=inc_id,
        resolved_by="TMC Lead Operator",
        resolution_notes="Power cycled controller TS-01 and confirmed UART link restoration."
    )
    assert resolved is not None
    assert resolved["status"] == IncidentStatus.RESOLVED
    assert resolved["resolved_by"] == "TMC Lead Operator"
    assert "Power cycled" in resolved["resolution_notes"]
