# -*- coding: utf-8 -*-
"""Priority 1 tests: Multi-Ambulance Route Isolation, Overlap Analysis & Non-Cancellation."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from bson import ObjectId
import pytest
from httpx import ASGITransport, AsyncClient

import app.main as main_mod
import app.operations_routes as ops_mod
import app.services.route_management_service as rms_mod
import app.trips.trip_routes as trips_mod
import app.users.user_routes as users_mod
from app.utils.security import create_token


def _matches_filter(doc: dict, flt: dict | None) -> bool:
    if not flt:
        return True
    for key, expected in flt.items():
        if key == "$or":
            if not any(_matches_filter(doc, sub) for sub in expected):
                return False
            continue
        if key == "$and":
            if not all(_matches_filter(doc, sub) for sub in expected):
                return False
            continue
        val = doc.get(key)
        if isinstance(expected, dict):
            if "$in" in expected and val not in expected["$in"]:
                return False
            if "$ne" in expected and val == expected["$ne"]:
                return False
        else:
            if val != expected:
                return False
    return True


class _InMemoryCursor:
    def __init__(self, items: list[dict]):
        self._items = items
        self._limit = None

    def sort(self, field: str, direction: int = 1):
        self._items.sort(key=lambda d: (d.get(field) is None, str(d.get(field) or "")), reverse=(direction == -1))
        return self

    def limit(self, n: int):
        self._limit = n
        return self

    async def to_list(self, length: int = 100):
        cap = self._limit if self._limit is not None else length
        return [dict(d) for d in self._items[:cap]]


class InMemoryCollection:
    def __init__(self, initial=None):
        self.docs: list[dict] = list(initial or [])

    async def insert_one(self, doc: dict):
        copy = dict(doc)
        copy.setdefault("_id", ObjectId())
        self.docs.append(copy)
        res = MagicMock()
        res.inserted_id = copy["_id"]
        return res

    async def find_one(self, flt=None, *args, **kwargs):
        for doc in reversed(self.docs):
            if _matches_filter(doc, flt):
                return dict(doc)
        return None

    async def update_one(self, flt: dict, update: dict, upsert: bool = False):
        for doc in self.docs:
            if _matches_filter(doc, flt):
                if "$set" in update:
                    doc.update(update["$set"])
                return MagicMock(modified_count=1, matched_count=1)
        if upsert:
            new_doc = dict(flt)
            new_doc.update(update.get("$set", {}))
            await self.insert_one(new_doc)
            return MagicMock(modified_count=1, matched_count=1)
        return MagicMock(modified_count=0, matched_count=0)

    async def update_many(self, flt: dict, update: dict):
        count = 0
        for doc in self.docs:
            if _matches_filter(doc, flt):
                if "$set" in update:
                    doc.update(update["$set"])
                count += 1
        return MagicMock(modified_count=count)

    def find(self, flt=None, *args, **kwargs):
        cur = _InMemoryCursor([dict(d) for d in self.docs if _matches_filter(d, flt)])
        sort = kwargs.get("sort")
        if sort and isinstance(sort, list) and len(sort) > 0:
            cur.sort(sort[0][0], sort[0][1])
        limit = kwargs.get("limit")
        if limit:
            cur.limit(limit)
        return cur


@pytest.fixture
def mock_db(monkeypatch):
    hosp_a_id = ObjectId()
    hosp_b_id = ObjectId()
    driver_oid = ObjectId()
    fake_db = SimpleNamespace(
        trips=InMemoryCollection(),
        drivers=InMemoryCollection([{
            "_id": driver_oid,
            "driverId": "DRV-001",
            "name": "Demo Driver",
            "ambulanceNumber": "KA-09-EM-108",
            "status": "ACTIVE",
        }]),
        users=InMemoryCollection(),
        ambulances=InMemoryCollection([{"vehicleNumber": "KA-09-EM-108", "status": "Available"}]),
        hospitals=InMemoryCollection([
            {"_id": hosp_a_id, "id": str(hosp_a_id), "name": "Hospital A", "latitude": 12.3100, "longitude": 76.6400, "address": "Mysuru A"},
            {"_id": hosp_b_id, "id": str(hosp_b_id), "name": "Hospital B", "latitude": 12.3300, "longitude": 76.6700, "address": "Mysuru B"},
        ]),
        admins=InMemoryCollection(),
        medical_officers=InMemoryCollection(),
        junctions=InMemoryCollection([{
            "_id": ObjectId(),
            "junction_id": "JNC-001",
            "name": "Ramaswamy Circle",
            "latitude": 12.3050,
            "longitude": 76.6450,
            "active": True,
        }]),
        devices=InMemoryCollection(),
        audit_logs=InMemoryCollection(),
        ambulance_violations=InMemoryCollection(),
        trip_locations=InMemoryCollection(),
        vehicle_locations=InMemoryCollection(),
        notifications=InMemoryCollection(),
        junction_reservations=InMemoryCollection(),
        hardware_commands=InMemoryCollection(),
        _hosp_a_id=str(hosp_a_id),
        _hosp_b_id=str(hosp_b_id),
        _driver_oid=str(driver_oid),
    )
    for mod in (main_mod, trips_mod, users_mod, ops_mod, rms_mod):
        monkeypatch.setattr(mod, "db", fake_db)
    # Prevent user_routes / auth from touching real motor db
    import app.auth.auth_service as auth_svc_mod
    monkeypatch.setattr(auth_svc_mod, "db", fake_db)
    return fake_db


def _auth(role: str, user_id: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_token({'user_id': user_id, 'role': role})}"}


@pytest.mark.asyncio
async def test_two_simultaneous_ambulances_never_cancel_each_other_even_with_shared_demo_login(mock_db):
    """Test Case 1: Two simultaneous browser sessions using same demo driver account keep separate routes & active status."""
    transport = ASGITransport(app=main_mod.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r1 = await client.post(
            "/api/trip/start",
            headers=_auth("driver", mock_db._driver_oid),
            json={
                "hospitalId": mock_db._hosp_a_id,
                "latitude": 12.2900,
                "longitude": 76.6300,
                "ambulanceNumber": "KA-09-EM-108",
                "sessionId": "tab-user-a",
                "routeCoordinates": [[12.2900, 76.6300], [12.3000, 76.6350], [12.3100, 76.6400]],
            },
        )
        assert r1.status_code == 200
        t1 = r1.json()

        r2 = await client.post(
            "/api/trip/start",
            headers=_auth("driver", mock_db._driver_oid),
            json={
                "hospitalId": mock_db._hosp_b_id,
                "latitude": 12.2950,
                "longitude": 76.6800,
                "ambulanceNumber": "KA-09-EM-108",
                "sessionId": "tab-user-b",
                "routeCoordinates": [[12.2950, 76.6800], [12.3120, 76.6750], [12.3300, 76.6700]],
            },
        )
        assert r2.status_code == 200
        t2 = r2.json()

        assert t1["id"] != t2["id"]
        assert t1["hospitalName"] == "Hospital A"
        assert t2["hospitalName"] == "Hospital B"
        assert t1["ambulanceNumber"] != t2["ambulanceNumber"]
        assert len(mock_db.trips.docs) == 2
        assert all(doc["status"] == "ACTIVE" for doc in mock_db.trips.docs)

        # Live ambulances returns BOTH active sessions (not collapsed by driver_id)
        live = await client.get("/api/admin/live-ambulances", headers=_auth("admin", "admin-1"))
        assert live.status_code == 200
        items = live.json()
        assert len(items) == 2
        assert {item["tripId"] for item in items} == {t1["id"], t2["id"]}
        assert all(len(item["routeCoordinates"]) == 3 for item in items)

        # TMC corridors returns BOTH active corridors
        tmc = await client.get("/api/tmc/corridors", headers=_auth("tmc-operator", "tmc-1"))
        assert tmc.status_code == 200
        assert len(tmc.json()) == 2


@pytest.mark.asyncio
async def test_changing_hospital_on_one_trip_does_not_affect_other_ambulance(mock_db):
    """Changing destination hospital on Trip B leaves Trip A's hospital and route untouched."""
    transport = ASGITransport(app=main_mod.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r1 = await client.post(
            "/api/trip/start",
            headers=_auth("driver", "drv-a"),
            json={
                "hospitalId": mock_db._hosp_a_id,
                "latitude": 12.29,
                "longitude": 76.63,
                "ambulanceNumber": "AMB-101",
                "sessionId": "sess-a",
                "routeCoordinates": [[12.29, 76.63], [12.31, 76.64]],
            },
        )
        r2 = await client.post(
            "/api/trip/start",
            headers=_auth("driver", "drv-b"),
            json={
                "hospitalId": mock_db._hosp_b_id,
                "latitude": 12.30,
                "longitude": 76.69,
                "ambulanceNumber": "AMB-102",
                "sessionId": "sess-b",
                "routeCoordinates": [[12.30, 76.69], [12.33, 76.67]],
            },
        )
        id1 = r1.json()["id"]
        id2 = r2.json()["id"]

        chg = await client.post(
            "/api/trip/change-hospital",
            headers=_auth("driver", "drv-b"),
            json={
                "tripId": id2,
                "hospitalId": mock_db._hosp_a_id,
                "hospitalName": "Hospital A",
                "destination": {"latitude": 12.3100, "longitude": 76.6400},
                "route": {"distanceKm": 5.5, "etaMin": 9},
                "routeCoordinates": [[12.30, 76.69], [12.305, 76.66], [12.31, 76.64]],
            },
        )
        assert chg.status_code == 200

        s1 = await client.get(f"/api/trip/status/{id1}", headers=_auth("driver", "drv-a"))
        s2 = await client.get(f"/api/trip/status/{id2}", headers=_auth("driver", "drv-b"))
        assert s1.json()["status"] == "ACTIVE"
        assert s1.json()["routeCoordinates"] == [[12.29, 76.63], [12.31, 76.64]]
        assert s2.json()["hospitalName"] == "Hospital A"
        assert len(s2.json()["routeCoordinates"]) == 3

        # Route switch on Trip A recalculates ONLY Trip A, preserving Hospital A and leaving Trip B untouched
        sw = await client.post(
            "/api/trip/route-switch",
            headers=_auth("driver", "drv-a"),
            json={
                "tripId": id1,
                "reason": "Route deviation recalculation",
                "toEtaMin": 7.5,
                "distanceKm": 4.8,
                "newRouteCoordinates": [[12.29, 76.63], [12.298, 76.638], [12.305, 76.639], [12.31, 76.64]],
            },
        )
        assert sw.status_code == 200
        s1_after = await client.get(f"/api/trip/status/{id1}", headers=_auth("driver", "drv-a"))
        s2_after = await client.get(f"/api/trip/status/{id2}", headers=_auth("driver", "drv-b"))
        assert len(s1_after.json()["routeCoordinates"]) == 4
        assert s1_after.json()["hospitalName"] == "Hospital A"
        assert len(s2_after.json()["routeCoordinates"]) == 3


def test_geometry_distinguishes_ordinary_intersection_from_junction_and_shared_segment():
    """Test Case 3 & Geometry Rules: Ordinary crossing != Physical Junction FIFO, Shared Segment detected cleanly."""
    # Two perpendicular routes crossing at (12.2800, 76.6200) — far from JNC-001 at (12.3050, 76.6450)
    route_a = [[12.2750, 76.6200], [12.2800, 76.6200], [12.2850, 76.6200]]
    route_b = [[12.2800, 76.6150], [12.2800, 76.6200], [12.2800, 76.6250]]
    junctions = [{"junction_id": "JNC-001", "latitude": 12.3050, "longitude": 76.6450, "active": True}]

    ordinary = rms_mod.RouteManagementService.analyze_route_pair_geometry(route_a, route_b, junctions)
    assert ordinary["hasConflict"] is True
    assert ordinary["conflictType"] == "ORDINARY_ROAD_INTERSECTION"
    assert ordinary["requiresJunctionFifo"] is False

    # Two routes sharing 4 consecutive highway vertices
    shared_a = [[12.290, 76.610], [12.295, 76.620], [12.300, 76.625], [12.305, 76.630], [12.315, 76.640]]
    shared_b = [[12.288, 76.620], [12.295, 76.620], [12.300, 76.625], [12.305, 76.630], [12.320, 76.650]]
    shared = rms_mod.RouteManagementService.analyze_route_pair_geometry(shared_a, shared_b, [])
    assert shared["hasConflict"] is True
    assert shared["conflictType"] == "SHARED_ROAD_SEGMENT"
    assert shared["sharedPointsCount"] >= 3


@pytest.mark.asyncio
async def test_shared_segment_calculates_alternative_preserving_hospital_and_keeps_both_active_on_fallback(mock_db):
    """Test Case 2 & Fallback: Shared road triggers alternative route preserving hospital; if none available, both remain ACTIVE."""
    t1_id = ObjectId()
    t2_id = ObjectId()
    mock_db.trips.docs.extend([
        {
            "_id": t1_id,
            "status": "ACTIVE",
            "ambulanceNumber": "AMB-1",
            "hospitalId": mock_db._hosp_a_id,
            "hospitalName": "Hospital A",
            "destination": {"latitude": 12.325, "longitude": 76.650},
            "lastLocation": {"latitude": 12.285, "longitude": 76.620},
            "route": {"distanceKm": 5.0, "etaMin": 8.0},
            "routeCoordinates": [[12.285, 76.620], [12.290, 76.625], [12.295, 76.630], [12.300, 76.635], [12.325, 76.650]],
        },
        {
            "_id": t2_id,
            "status": "ACTIVE",
            "ambulanceNumber": "AMB-2",
            "hospitalId": mock_db._hosp_b_id,
            "hospitalName": "Hospital B",
            "destination": {"latitude": 12.330, "longitude": 76.670},
            "lastLocation": {"latitude": 12.286, "longitude": 76.622},
            "route": {"distanceKm": 5.2, "etaMin": 8.5},
            "routeCoordinates": [[12.286, 76.622], [12.290, 76.625], [12.295, 76.630], [12.300, 76.635], [12.330, 76.670]],
        },
    ])

    alt_osrm_payload = {
        "routes": [
            {
                "distance": 6200,
                "duration": 600,
                "geometry": {
                    # GeoJSON order [lng, lat] completely avoiding [12.290..12.300, 76.625..76.635]
                    "coordinates": [[76.622, 12.286], [76.660, 12.292], [76.668, 12.310], [76.670, 12.330]],
                },
            }
        ]
    }
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = alt_osrm_payload

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value.get = AsyncMock(return_value=mock_resp)

    with patch("app.services.route_management_service.httpx.AsyncClient", return_value=mock_client):
        conflicts = await rms_mod.RouteManagementService.coordinate_active_routes(trigger_trip_id=str(t1_id))

    assert len(conflicts) == 1
    assert conflicts[0]["rerouteActivated"] is True
    assert conflicts[0]["bothRoutesActive"] is True

    t2_doc = await mock_db.trips.find_one({"_id": t2_id})
    assert t2_doc["status"] == "ACTIVE"
    assert t2_doc["hospitalName"] == "Hospital B"  # Original hospital preserved!
    assert t2_doc["activeRouteType"] == "ALTERNATIVE_AUTOMATIC"
    assert [12.292, 76.66] in t2_doc["routeCoordinates"]

    # Now test NO alternative fallback (OSRM fails / returns only overlapping): BOTH stay ACTIVE!
    t2_doc_raw = next(d for d in mock_db.trips.docs if d["_id"] == t2_id)
    t2_doc_raw["activeRouteType"] = "PRIMARY"
    t2_doc_raw["routeCoordinates"] = [[12.286, 76.622], [12.290, 76.625], [12.295, 76.630], [12.300, 76.635], [12.330, 76.670]]

    mock_fail_client = AsyncMock()
    mock_fail_client.__aenter__.return_value.get = AsyncMock(side_effect=RuntimeError("OSRM offline"))
    with patch("app.services.route_management_service.httpx.AsyncClient", return_value=mock_fail_client):
        res = await rms_mod.RouteManagementService.coordinate_active_routes(trigger_trip_id=str(t1_id))

    assert len(res) == 1
    assert res[0]["rerouteActivated"] is False
    assert all(d["status"] == "ACTIVE" for d in mock_db.trips.docs)
