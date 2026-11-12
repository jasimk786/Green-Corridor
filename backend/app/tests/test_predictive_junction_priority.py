# -*- coding: utf-8 -*-
"""Predictive Multi-Ambulance Junction Priority Management Test Suite (Tests 1-6)."""

from datetime import datetime, timedelta, timezone
from bson import ObjectId
import pytest

import app.main as main_mod
import app.services.corridor_intelligence_service as cis_mod
import app.services.multi_ambulance_coordination_service as macs_mod
import app.services.route_management_service as rms_mod
import app.services.system_health_service as shs_mod
import app.trips.trip_routes as trips_mod
from app.services.corridor_intelligence_service import CorridorIntelligenceService, SignalState
from app.services.route_management_service import RouteManagementService
from app.tests.test_multi_ambulance_fifo import InMemoryCollection, _FakeDB


@pytest.fixture
def pred_env(monkeypatch):
    CorridorIntelligenceService._junction_states.clear()
    CorridorIntelligenceService._junction_locks.clear()
    shs_mod.SystemHealthService._ambulance_health.clear()
    shs_mod.SystemHealthService._junction_health.clear()
    monkeypatch.setattr(CorridorIntelligenceService, "GPS_STALE_TIMEOUT_SEC", 45.0)

    j1 = {
        "_id": ObjectId(),
        "junction_id": "J-PRED-1",
        "name": "Ramaswamy Circle",
        "latitude": 12.3000,
        "longitude": 76.6500,
        "activation_radius_m": 500.0,
        "active": True,
    }
    j2 = {
        "_id": ObjectId(),
        "junction_id": "J-PRED-2",
        "name": "KR Circle",
        "latitude": 12.3400,
        "longitude": 76.6900,
        "activation_radius_m": 500.0,
        "active": True,
    }
    fake_db = _FakeDB(
        trips=InMemoryCollection(),
        junctions=InMemoryCollection([j1, j2]),
    )
    for mod in (main_mod, cis_mod, macs_mod, rms_mod, shs_mod, trips_mod):
        monkeypatch.setattr(mod, "db", fake_db)
    return fake_db


def _build_route_trip(
    trip_oid: ObjectId,
    amb_num: str,
    route_coords: list,
    junction_seq: list,
    lat: float,
    lng: float,
    speed_kmh: float,
    heading: int = 180,
    gps_ts: datetime | None = None,
):
    return {
        "_id": trip_oid,
        "status": "ACTIVE",
        "emergencyActive": True,
        "ambulanceNumber": amb_num,
        "hospitalName": f"Hospital-{amb_num}",
        "routeCoordinates": route_coords,
        "junctionSequence": junction_seq,
        "lastLocation": {
            "latitude": lat,
            "longitude": lng,
            "speedKmh": speed_kmh,
            "heading": heading,
            "timestamp": (gps_ts or datetime.now(timezone.utc)).isoformat(),
        },
    }


@pytest.mark.asyncio
async def test_1_earliest_predicted_arrival_gets_first_priority(pred_env):
    """Test 1: Both ambulances approach J-PRED-1; earliest predicted arrival gets priority rank #1."""
    t_a, t_b = ObjectId(), ObjectId()
    seq_a = [{
        "junction_id": "J-PRED-1",
        "name": "Ramaswamy Circle",
        "center": {"latitude": 12.3000, "longitude": 76.6500},
        "activation_radius_m": 500.0,
        "approach_direction": "north",
        "exit_direction": "south",
        "route_index": 1,
        "cleared": False,
    }]
    seq_b = [{
        "junction_id": "J-PRED-1",
        "name": "Ramaswamy Circle",
        "center": {"latitude": 12.3000, "longitude": 76.6500},
        "activation_radius_m": 500.0,
        "approach_direction": "east",
        "exit_direction": "west",
        "route_index": 1,
        "cleared": False,
    }]

    # A is ~1.1km North moving at 60 km/h (~66s ETA); B is ~1.5km East moving at 35 km/h (~154s ETA)
    trip_a = _build_route_trip(
        t_a, "AMB-A",
        [[12.3100, 76.6500], [12.3000, 76.6500], [12.2900, 76.6500]],
        seq_a, 12.3100, 76.6500, speed_kmh=60.0, heading=180,
    )
    trip_b = _build_route_trip(
        t_b, "AMB-B",
        [[12.3000, 76.6640], [12.3000, 76.6500], [12.3000, 76.6360]],
        seq_b, 12.3000, 76.6640, speed_kmh=35.0, heading=270,
    )
    pred_env.trips.docs.extend([trip_a, trip_b])

    queues = await CorridorIntelligenceService.refresh_predictive_priorities()
    q1 = queues["J-PRED-1"]
    assert [item["ambulance_id"] for item in q1] == ["AMB-A", "AMB-B"]
    assert q1[0]["priority_rank"] == 1
    assert q1[1]["priority_rank"] == 2
    assert q1[0]["eta_sec"] < q1[1]["eta_sec"]


@pytest.mark.asyncio
async def test_2_faster_second_ambulance_updates_pending_queue_before_grant(pred_env):
    """Test 2: Before any signal grant, faster AMB-B overtakes AMB-A in pending priority queue (with hysteresis)."""
    t_a, t_b = ObjectId(), ObjectId()
    seq_a = [{
        "junction_id": "J-PRED-1",
        "name": "Ramaswamy Circle",
        "center": {"latitude": 12.3000, "longitude": 76.6500},
        "activation_radius_m": 500.0,
        "approach_direction": "north",
        "exit_direction": "south",
        "route_index": 1,
        "cleared": False,
    }]
    seq_b = [{
        "junction_id": "J-PRED-1",
        "name": "Ramaswamy Circle",
        "center": {"latitude": 12.3000, "longitude": 76.6500},
        "activation_radius_m": 500.0,
        "approach_direction": "east",
        "exit_direction": "west",
        "route_index": 1,
        "cleared": False,
    }]

    trip_a = _build_route_trip(
        t_a, "AMB-A",
        [[12.3100, 76.6500], [12.3000, 76.6500], [12.2900, 76.6500]],
        seq_a, 12.3100, 76.6500, speed_kmh=55.0, heading=180,
    )
    trip_b = _build_route_trip(
        t_b, "AMB-B",
        [[12.3000, 76.6620], [12.3000, 76.6500], [12.3000, 76.6380]],
        seq_b, 12.3000, 76.6620, speed_kmh=30.0, heading=270,
    )
    pred_env.trips.docs.extend([trip_a, trip_b])

    queues = await CorridorIntelligenceService.refresh_predictive_priorities()
    assert [i["ambulance_id"] for i in queues["J-PRED-1"]] == ["AMB-A", "AMB-B"]

    # Now AMB-A slows down to 25 km/h and AMB-B speeds up to 90 km/h (no signal granted yet)
    trip_a["lastLocation"]["speedKmh"] = 25.0
    trip_b["lastLocation"]["speedKmh"] = 90.0
    queues = await CorridorIntelligenceService.refresh_predictive_priorities()
    assert [i["ambulance_id"] for i in queues["J-PRED-1"]] == ["AMB-B", "AMB-A"]
    assert queues["J-PRED-1"][0]["priority_rank"] == 1


@pytest.mark.asyncio
async def test_3_granted_green_locked_until_confirmed_clearance(pred_env):
    """Test 3: Once AMB-A receives green, AMB-B speeding up cannot steal green until AMB-A clears."""
    t_a, t_b = ObjectId(), ObjectId()
    seq_a = [{
        "junction_id": "J-PRED-1",
        "name": "Ramaswamy Circle",
        "center": {"latitude": 12.3000, "longitude": 76.6500},
        "activation_radius_m": 500.0,
        "approach_direction": "north",
        "exit_direction": "south",
        "route_index": 1,
        "cleared": False,
    }]
    seq_b = [{
        "junction_id": "J-PRED-1",
        "name": "Ramaswamy Circle",
        "center": {"latitude": 12.3000, "longitude": 76.6500},
        "activation_radius_m": 500.0,
        "approach_direction": "east",
        "exit_direction": "west",
        "route_index": 1,
        "cleared": False,
    }]

    trip_a = _build_route_trip(
        t_a, "AMB-A",
        [[12.3030, 76.6500], [12.3000, 76.6500], [12.2970, 76.6500]],
        seq_a, 12.3030, 76.6500, speed_kmh=35.0, heading=180,
    )
    trip_b = _build_route_trip(
        t_b, "AMB-B",
        [[12.3000, 76.6535], [12.3000, 76.6500], [12.3000, 76.6465]],
        seq_b, 12.3000, 76.6535, speed_kmh=40.0, heading=270,
    )
    pred_env.trips.docs.extend([trip_a, trip_b])

    # AMB-A enters preemption zone and receives GREEN_BLUE
    res_a = await CorridorIntelligenceService.evaluate_ambulance_progress(trip_a, 12.3030, 76.6500, 35.0, 180)
    assert res_a["priorityStatus"] == "PRIORITY_ACTIVE"
    assert res_a["signalLights"]["north"] == "GREEN_BLUE"

    # AMB-B enters waiting zone moving very fast (100 km/h) -> MUST still wait behind locked AMB-A!
    trip_b["lastLocation"]["speedKmh"] = 100.0
    res_b = await CorridorIntelligenceService.evaluate_ambulance_progress(trip_b, 12.3000, 76.6535, 100.0, 270)
    queues = await CorridorIntelligenceService.refresh_predictive_priorities()
    assert res_b["priorityStatus"] == "WAITING"
    assert res_b["signalLights"]["east"] == "RED"
    assert queues["J-PRED-1"][0]["ambulance_id"] == "AMB-A"
    assert queues["J-PRED-1"][0]["signal_granted"] is True

    # AMB-A crosses center (<85m) and clears (>120m South) -> AMB-B promoted!
    await CorridorIntelligenceService.evaluate_ambulance_progress(trip_a, 12.3002, 76.6500, 35.0, 180)
    await CorridorIntelligenceService.evaluate_ambulance_progress(trip_a, 12.2980, 76.6500, 35.0, 180)

    state = CorridorIntelligenceService.get_junction_state("J-PRED-1")
    assert state["controlling_trip_id"] == str(t_b)
    assert state["lights"]["east"] == "GREEN_BLUE"
    assert state["lights"]["north"] == "RED"


@pytest.mark.asyncio
async def test_4_intersecting_routes_without_conflicting_junction_keep_both_active(pred_env):
    """Test 4: Routes intersecting away from physical junctions + non-conflicting opposite lanes never cancel."""
    t_a, t_b = ObjectId(), ObjectId()
    # Cross at (12.3200, 76.6700), far from J-PRED-1 (12.3000, 76.6500) and J-PRED-2 (12.3400, 76.6900)
    trip_a = _build_route_trip(
        t_a, "AMB-A",
        [[12.3150, 76.6700], [12.3250, 76.6700]],
        [], 12.3150, 76.6700, speed_kmh=45.0, heading=0,
    )
    trip_b = _build_route_trip(
        t_b, "AMB-B",
        [[12.3200, 76.6650], [12.3200, 76.6750]],
        [], 12.3200, 76.6650, speed_kmh=45.0, heading=90,
    )
    pred_env.trips.docs.extend([trip_a, trip_b])

    conflicts = await RouteManagementService.coordinate_active_routes()
    assert len(conflicts) == 1
    assert conflicts[0]["conflictType"] == "ORDINARY_ROAD_INTERSECTION"
    assert conflicts[0]["requiresJunctionFifo"] is False
    assert conflicts[0]["bothRoutesActive"] is True
    assert trip_a["status"] == "ACTIVE"
    assert trip_b["status"] == "ACTIVE"

    # Also verify non-conflicting opposite parallel lanes (N->S and S->N) at J-PRED-1 do not block
    is_conf, _ = CorridorIntelligenceService._are_movements_conflicting("north", "south", "south", "north", 20.0, 22.0)
    assert is_conf is False


@pytest.mark.asyncio
async def test_5_independent_priority_across_different_junctions(pred_env):
    """Test 5: Ambulances approaching J-PRED-1 and J-PRED-2 operate completely independently."""
    t_1, t_2 = ObjectId(), ObjectId()
    trip_1 = _build_route_trip(
        t_1, "AMB-1",
        [[12.3030, 76.6500], [12.3000, 76.6500], [12.2970, 76.6500]],
        [{
            "junction_id": "J-PRED-1", "name": "Ramaswamy Circle",
            "center": {"latitude": 12.3000, "longitude": 76.6500},
            "activation_radius_m": 500.0, "approach_direction": "north",
            "exit_direction": "south", "route_index": 1, "cleared": False,
        }],
        12.3030, 76.6500, speed_kmh=45.0, heading=180,
    )
    trip_2 = _build_route_trip(
        t_2, "AMB-2",
        [[12.3430, 76.6900], [12.3400, 76.6900], [12.3370, 76.6900]],
        [{
            "junction_id": "J-PRED-2", "name": "KR Circle",
            "center": {"latitude": 12.3400, "longitude": 76.6900},
            "activation_radius_m": 500.0, "approach_direction": "north",
            "exit_direction": "south", "route_index": 1, "cleared": False,
        }],
        12.3430, 76.6900, speed_kmh=45.0, heading=180,
    )
    pred_env.trips.docs.extend([trip_1, trip_2])

    r1 = await CorridorIntelligenceService.evaluate_ambulance_progress(trip_1, 12.3030, 76.6500, 45.0, 180)
    r2 = await CorridorIntelligenceService.evaluate_ambulance_progress(trip_2, 12.3430, 76.6900, 45.0, 180)

    assert r1["priorityStatus"] == "PRIORITY_ACTIVE"
    assert r2["priorityStatus"] == "PRIORITY_ACTIVE"
    assert CorridorIntelligenceService.get_junction_state("J-PRED-1")["controlling_trip_id"] == str(t_1)
    assert CorridorIntelligenceService.get_junction_state("J-PRED-2")["controlling_trip_id"] == str(t_2)


@pytest.mark.asyncio
async def test_6_gps_loss_prevents_unsafe_priority_grant(pred_env):
    """Test 6: Outdated/stale GPS timestamp must not grant unsafe priority; live ambulance takes #1."""
    t_stale, t_live = ObjectId(), ObjectId()
    stale_ts = datetime.now(timezone.utc) - timedelta(seconds=120)

    seq_stale = [{
        "junction_id": "J-PRED-1", "name": "Ramaswamy Circle",
        "center": {"latitude": 12.3000, "longitude": 76.6500},
        "activation_radius_m": 500.0, "approach_direction": "north",
        "exit_direction": "south", "route_index": 1, "cleared": False,
    }]
    seq_live = [{
        "junction_id": "J-PRED-1", "name": "Ramaswamy Circle",
        "center": {"latitude": 12.3000, "longitude": 76.6500},
        "activation_radius_m": 500.0, "approach_direction": "east",
        "exit_direction": "west", "route_index": 1, "cleared": False,
    }]

    trip_stale = _build_route_trip(
        t_stale, "AMB-STALE",
        [[12.3020, 76.6500], [12.3000, 76.6500], [12.2980, 76.6500]],
        seq_stale, 12.3020, 76.6500, speed_kmh=80.0, heading=180, gps_ts=stale_ts,
    )
    trip_live = _build_route_trip(
        t_live, "AMB-LIVE",
        [[12.3000, 76.6540], [12.3000, 76.6500], [12.3000, 76.6460]],
        seq_live, 12.3000, 76.6540, speed_kmh=45.0, heading=270,
    )
    pred_env.trips.docs.extend([trip_stale, trip_live])

    # Stale GPS must NOT get a signal grant
    res_stale = await CorridorIntelligenceService.evaluate_ambulance_progress(
        trip_stale, 12.3020, 76.6500, 80.0, 180, gps_timestamp=stale_ts
    )
    assert res_stale["priorityStatus"] != "PRIORITY_ACTIVE"
    assert res_stale["conflictStatus"] == "GPS_UNRELIABLE"

    # Live GPS ambulance receives #1 priority & green safely
    res_live = await CorridorIntelligenceService.evaluate_ambulance_progress(
        trip_live, 12.3000, 76.6540, 45.0, 270
    )
    queues = await CorridorIntelligenceService.refresh_predictive_priorities()
    assert res_live["priorityStatus"] == "PRIORITY_ACTIVE"
    assert queues["J-PRED-1"][0]["ambulance_id"] == "AMB-LIVE"
    assert queues["J-PRED-1"][1]["eta_reliable"] is False
    assert queues["J-PRED-1"][1]["eta_reason"] == "GPS_STALE"

