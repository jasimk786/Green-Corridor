# -*- coding: utf-8 -*-
"""Tests for automatic route deviation recalculation and multi-ambulance isolation."""

from bson import ObjectId
import pytest
from httpx import ASGITransport, AsyncClient

import app.main as main_mod
import app.services.corridor_intelligence_service as cis_mod
import app.services.route_management_service as rms_mod
import app.trips.trip_routes as trips_mod
from app.services.corridor_intelligence_service import CorridorIntelligenceService
from app.services.route_management_service import RouteManagementService
from app.tests.test_multi_ambulance_fifo import InMemoryCollection, _FakeDB, _auth


@pytest.fixture
def reroute_env(monkeypatch):
    CorridorIntelligenceService._junction_states.clear()
    CorridorIntelligenceService._junction_locks.clear()

    j1 = {
        "_id": ObjectId(),
        "junction_id": "J-REROUTE-1",
        "name": "Ramaswamy Circle",
        "latitude": 12.3000,
        "longitude": 76.6500,
        "activation_radius_m": 500,
        "active": True,
    }
    j2 = {
        "_id": ObjectId(),
        "junction_id": "J-REROUTE-2",
        "name": "KR Circle",
        "latitude": 12.3150,
        "longitude": 76.6650,
        "activation_radius_m": 500,
        "active": True,
    }

    fake_db = _FakeDB(
        trips=InMemoryCollection(),
        junctions=InMemoryCollection([j1, j2]),
    )
    for mod in (main_mod, cis_mod, rms_mod, trips_mod):
        monkeypatch.setattr(mod, "db", fake_db)
    return fake_db


@pytest.mark.asyncio
async def test_invalid_or_empty_reroute_does_not_overwrite_valid_route(reroute_env):
    t_a = ObjectId()
    original_coords = [[12.2900, 76.6500], [12.3000, 76.6500], [12.3100, 76.6500]]
    reroute_env.trips.docs.append({
        "_id": t_a,
        "status": "ACTIVE",
        "emergencyActive": True,
        "ambulanceNumber": "AMB-1",
        "hospitalId": "H-1",
        "hospitalName": "Apollo BGS",
        "driverId": "drv-1",
        "routeCoordinates": list(original_coords),
        "approvedRouteCoordinates": list(original_coords),
        "remainingDistanceKm": 2.4,
        "remainingEtaMin": 4.0,
        "junctionSequence": [],
    })

    # Service-level validation rejects empty / single-point / out-of-range routes
    assert await RouteManagementService.recalculate_route_for_trip(str(t_a), []) is None
    assert await RouteManagementService.recalculate_route_for_trip(str(t_a), [[12.3, 76.65]]) is None
    assert await RouteManagementService.recalculate_route_for_trip(str(t_a), [[999.0, 76.65], [12.31, 76.65]]) is None

    # API-level validation does not overwrite valid routeCoordinates with empty/invalid coordinates
    async with AsyncClient(transport=ASGITransport(app=main_mod.app), base_url="http://test") as client:
        resp = await client.post(
            "/api/trip/route-switch",
            headers=_auth("driver", "drv-1"),
            json={
                "tripId": str(t_a),
                "reason": "Route deviation recalculation",
                "newRouteCoordinates": [],
            },
        )
        assert resp.status_code == 200

    saved = await reroute_env.trips.find_one({"_id": t_a})
    assert saved["routeCoordinates"] == original_coords
    assert saved["approvedRouteCoordinates"] == original_coords
    assert saved["hospitalName"] == "Apollo BGS"


@pytest.mark.asyncio
async def test_valid_route_switch_updates_only_deviated_ambulance_and_refreshes_priorities(reroute_env):
    t_a = ObjectId()
    t_b = ObjectId()

    orig_a = [[12.2900, 76.6500], [12.3000, 76.6500], [12.3100, 76.6500]]
    orig_b = [[12.3000, 76.6400], [12.3000, 76.6500], [12.3000, 76.6600]]
    # New route for AMB-A passes through J-REROUTE-2 instead of J-REROUTE-1
    new_a = [[12.3100, 76.6650], [12.3150, 76.6650], [12.3220, 76.6650]]

    reroute_env.trips.docs.extend([
        {
            "_id": t_a,
            "status": "ACTIVE",
            "emergencyActive": True,
            "ambulanceNumber": "AMB-A",
            "hospitalId": "H-1",
            "hospitalName": "Apollo BGS",
            "driverId": "drv-a",
            "currentSpeedKmh": 42.0,
            "currentLocation": {"latitude": 12.3100, "longitude": 76.6650},
            "routeCoordinates": list(orig_a),
            "approvedRouteCoordinates": list(orig_a),
            "remainingDistanceKm": 2.4,
            "remainingEtaMin": 4.0,
            "junctionSequence": [
                {
                    "junction_id": "J-REROUTE-1",
                    "name": "Ramaswamy Circle",
                    "center": {"latitude": 12.3000, "longitude": 76.6500},
                    "activation_radius_m": 500.0,
                    "approach_direction": "south",
                    "cleared": False,
                }
            ],
        },
        {
            "_id": t_b,
            "status": "ACTIVE",
            "emergencyActive": True,
            "ambulanceNumber": "AMB-B",
            "hospitalId": "H-2",
            "hospitalName": "JSS Hospital",
            "driverId": "drv-b",
            "currentSpeedKmh": 36.0,
            "currentLocation": {"latitude": 12.3000, "longitude": 76.6460},
            "routeCoordinates": list(orig_b),
            "approvedRouteCoordinates": list(orig_b),
            "remainingDistanceKm": 2.0,
            "remainingEtaMin": 3.5,
            "junctionSequence": [
                {
                    "junction_id": "J-REROUTE-1",
                    "name": "Ramaswamy Circle",
                    "center": {"latitude": 12.3000, "longitude": 76.6500},
                    "activation_radius_m": 500.0,
                    "approach_direction": "west",
                    "cleared": False,
                }
            ],
        },
    ])

    async with AsyncClient(transport=ASGITransport(app=main_mod.app), base_url="http://test") as client:
        resp = await client.post(
            "/api/trip/route-switch",
            headers=_auth("driver", "drv-a"),
            json={
                "tripId": str(t_a),
                "reason": "Route deviation recalculation",
                "fromRouteLabel": "Previous Route",
                "toRouteLabel": "Recalculated Route",
                "toEtaMin": 2.5,
                "distanceKm": 1.4,
                "newRouteCoordinates": new_a,
            },
        )
        assert resp.status_code == 200

    saved_a = await reroute_env.trips.find_one({"_id": t_a})
    saved_b = await reroute_env.trips.find_one({"_id": t_b})

    assert saved_a["status"] == "ACTIVE"
    assert saved_a["hospitalId"] == "H-1"
    assert saved_a["hospitalName"] == "Apollo BGS"
    assert saved_a["routeCoordinates"] == new_a
    assert saved_a["originalRouteCoordinates"] == orig_a
    assert saved_a["activeRouteType"] == "REROUTED"
    assert saved_a["remainingDistanceKm"] == 1.4
    assert saved_a["remainingEtaMin"] == 2.5
    assert [j["junction_id"] for j in saved_a["junctionSequence"]] == ["J-REROUTE-2"]

    # Other active ambulance must remain completely untouched
    assert saved_b["status"] == "ACTIVE"
    assert saved_b["hospitalName"] == "JSS Hospital"
    assert saved_b["routeCoordinates"] == orig_b
    assert [j["junction_id"] for j in saved_b["junctionSequence"]] == ["J-REROUTE-1"]

