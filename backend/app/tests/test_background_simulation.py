# -*- coding: utf-8 -*-
"""Tests for backend elapsed-time background simulation execution."""

from datetime import datetime, timedelta
from bson import ObjectId
import pytest

import app.services.background_simulation_service as bss_mod
import app.services.corridor_intelligence_service as cis_mod
from app.services.background_simulation_service import BackgroundSimulationService
from app.services.corridor_intelligence_service import CorridorIntelligenceService
from app.tests.test_multi_ambulance_fifo import InMemoryCollection, _FakeDB


@pytest.fixture
def bg_sim_env(monkeypatch):
    CorridorIntelligenceService._junction_states.clear()
    CorridorIntelligenceService._junction_locks.clear()

    fake_db = _FakeDB(
        trips=InMemoryCollection(),
        junctions=InMemoryCollection(),
        ambulances=InMemoryCollection(),
    )
    for mod in (bss_mod, cis_mod):
        monkeypatch.setattr(mod, "db", fake_db)
    return fake_db


@pytest.mark.asyncio
async def test_background_simulation_advances_independent_trips_and_skips_active_client(bg_sim_env):
    now_ms = int(datetime.utcnow().timestamp() * 1000)

    # Trip A: backgrounded for 60s at 36 km/h (10 m/s -> should advance ~600m)
    t_a = ObjectId()
    # Trip B: foreground client sent update 1s ago -> must be skipped (no redundant DB write)
    t_b = ObjectId()
    # Trip C: PAUSED -> must not advance
    t_c = ObjectId()
    # Trip D: REAL_GPS -> must not be touched by simulation runner
    t_d = ObjectId()

    route_a = [[12.2900, 76.6300], [12.3000, 76.6300], [12.3100, 76.6300]]
    route_b = [[12.3000, 76.6400], [12.3000, 76.6600]]

    bg_sim_env.trips.docs.extend([
        {
            "_id": t_a,
            "status": "ACTIVE",
            "emergencyActive": True,
            "movementMode": "SIMULATION",
            "ambulanceNumber": "AMB-SIM-A",
            "hospitalName": "Apollo BGS",
            "destination": {"latitude": 12.3100, "longitude": 76.6300},
            "routeCoordinates": route_a,
            "startedAt": datetime.utcnow() - timedelta(minutes=2),
            "simulationState": {
                "status": "RUNNING",
                "speedKmh": 36.0,
                "traveledMeters": 100.0,
                "lastTickMs": now_ms - 60_000,
            },
            "lastLocation": {"latitude": 12.2909, "longitude": 76.6300, "timestamp": now_ms - 60_000},
        },
        {
            "_id": t_b,
            "status": "ACTIVE",
            "emergencyActive": True,
            "movementMode": "SIMULATION",
            "ambulanceNumber": "AMB-SIM-B",
            "hospitalName": "JSS Hospital",
            "destination": {"latitude": 12.3000, "longitude": 76.6600},
            "routeCoordinates": route_b,
            "simulationState": {
                "status": "RUNNING",
                "speedKmh": 36.0,
                "traveledMeters": 50.0,
                "lastTickMs": now_ms - 1_000,
            },
            "lastLocation": {"latitude": 12.3000, "longitude": 76.6405, "timestamp": now_ms - 1_000},
        },
        {
            "_id": t_c,
            "status": "ACTIVE",
            "emergencyActive": True,
            "movementMode": "SIMULATION",
            "ambulanceNumber": "AMB-SIM-C",
            "destination": {"latitude": 12.3100, "longitude": 76.6300},
            "routeCoordinates": route_a,
            "simulationState": {
                "status": "PAUSED",
                "speedKmh": 36.0,
                "traveledMeters": 200.0,
                "lastTickMs": now_ms - 60_000,
            },
        },
        {
            "_id": t_d,
            "status": "ACTIVE",
            "emergencyActive": True,
            "movementMode": "REAL_GPS",
            "ambulanceNumber": "AMB-REAL-D",
            "destination": {"latitude": 12.3100, "longitude": 76.6300},
            "routeCoordinates": route_a,
            "lastLocation": {"latitude": 12.2950, "longitude": 76.6300, "timestamp": now_ms - 60_000},
        },
    ])

    advanced = await BackgroundSimulationService.tick_all_running_simulations(now_ms=now_ms)
    assert advanced == 1

    saved_a = await bg_sim_env.trips.find_one({"_id": t_a})
    saved_b = await bg_sim_env.trips.find_one({"_id": t_b})
    saved_c = await bg_sim_env.trips.find_one({"_id": t_c})
    saved_d = await bg_sim_env.trips.find_one({"_id": t_d})

    assert saved_a["status"] == "ACTIVE"
    assert 695.0 <= saved_a["simulationState"]["traveledMeters"] <= 705.0
    assert saved_a["lastLocation"]["latitude"] > 12.2950
    assert saved_a["lastLocation"]["movementMode"] == "SIMULATION"

    # Active foreground trip B, paused trip C, and REAL_GPS trip D must remain untouched
    assert saved_b["simulationState"]["traveledMeters"] == 50.0
    assert saved_c["simulationState"]["traveledMeters"] == 200.0
    assert saved_d["lastLocation"]["latitude"] == 12.2950


@pytest.mark.asyncio
async def test_background_simulation_auto_completes_on_arrival_while_screen_locked(bg_sim_env):
    now_ms = int(datetime.utcnow().timestamp() * 1000)
    t_a = ObjectId()
    route_a = [[12.2900, 76.6300], [12.3000, 76.6300]]  # ~1112m total

    bg_sim_env.trips.docs.append({
        "_id": t_a,
        "status": "ACTIVE",
        "emergencyActive": True,
        "movementMode": "SIMULATION",
        "ambulanceNumber": "AMB-ARRIVE",
        "hospitalName": "Apollo BGS",
        "destination": {"latitude": 12.3000, "longitude": 76.6300},
        "routeCoordinates": route_a,
        "startedAt": datetime.utcnow() - timedelta(minutes=3),
        "simulationState": {
            "status": "RUNNING",
            "speedKmh": 72.0,  # 20 m/s
            "traveledMeters": 500.0,
            "lastTickMs": now_ms - 120_000,  # 120s elapsed -> 2400m -> arrives at destination
        },
    })

    advanced = await BackgroundSimulationService.tick_all_running_simulations(now_ms=now_ms)
    assert advanced == 1

    saved = await bg_sim_env.trips.find_one({"_id": t_a})
    assert saved["status"] == "COMPLETED"
    assert saved["completionReason"] == "GEOFENCE_AUTO_END"
    assert saved["emergencyActive"] is False
    assert saved["simulationState"]["status"] == "COMPLETED"

