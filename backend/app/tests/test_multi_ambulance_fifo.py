# -*- coding: utf-8 -*-
"""Priority 2 comprehensive test suite: Per-Junction FIFO Coordination (12 Scenarios)."""

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

from bson import ObjectId
import pytest
from httpx import ASGITransport, AsyncClient

import app.junction_routes as junction_routes_mod
import app.main as main_mod
import app.services.corridor_intelligence_service as cis_mod
import app.services.multi_ambulance_coordination_service as macs_mod
import app.services.system_health_service as shs_mod
import app.trips.trip_routes as trips_mod
from app.services.corridor_intelligence_service import CorridorIntelligenceService, SignalState
from app.services.route_management_service import RouteManagementService
from app.utils.security import create_token


def _matches(doc: dict, flt: dict | None) -> bool:
    if not flt:
        return True
    for k, exp in flt.items():
        if k == "$or":
            if not any(_matches(doc, s) for s in exp):
                return False
            continue
        val = doc.get(k)
        if isinstance(exp, dict):
            if "$in" in exp and val not in exp["$in"]:
                return False
            if "$ne" in exp and val == exp["$ne"]:
                return False
        elif val != exp:
            return False
    return True


class _Cursor:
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
        for d in reversed(self.docs):
            if _matches(d, flt):
                return dict(d)
        return None

    async def find_one_and_update(self, flt, update):
        previous = await self.find_one(flt)
        if previous is not None:
            await self.update_one(flt, update)
        return previous

    async def update_one(self, flt: dict, update: dict, upsert: bool = False):
        for d in self.docs:
            if _matches(d, flt):
                if "$set" in update:
                    d.update(update["$set"])
                return MagicMock(modified_count=1, matched_count=1)
        if upsert:
            new_doc = dict(flt)
            new_doc.update(update.get("$setOnInsert", {}))
            new_doc.update(update.get("$set", {}))
            await self.insert_one(new_doc)
            return MagicMock(modified_count=1, matched_count=1)
        return MagicMock(modified_count=0, matched_count=0)

    async def update_many(self, flt: dict, update: dict):
        count = 0
        for d in self.docs:
            if _matches(d, flt):
                if "$set" in update:
                    d.update(update["$set"])
                count += 1
        return MagicMock(modified_count=count)

    def find(self, flt=None, *args, **kwargs):
        cur = _Cursor([dict(d) for d in self.docs if _matches(d, flt)])
        if kwargs.get("sort"):
            s = kwargs["sort"][0]
            cur.sort(s[0], s[1])
        if kwargs.get("limit"):
            cur.limit(kwargs["limit"])
        return cur


class _FakeDB:
    def __init__(self, **initial):
        for k, v in initial.items():
            setattr(self, k, v)

    def __getattr__(self, name: str):
        coll = InMemoryCollection()
        setattr(self, name, coll)
        return coll


@pytest.fixture
def fifo_env(monkeypatch):
    CorridorIntelligenceService._junction_states.clear()
    CorridorIntelligenceService._junction_locks.clear()
    shs_mod.SystemHealthService._ambulance_health.clear()
    shs_mod.SystemHealthService._junction_health.clear()
    monkeypatch.setattr(CorridorIntelligenceService, "GPS_STALE_TIMEOUT_SEC", 45.0)

    # Junction J1 at (12.3000, 76.6500); Junction J2 at (12.3300, 76.6800)
    j1 = {"_id": ObjectId(), "junction_id": "J-FIFO-1", "name": "Ramaswamy Circle", "latitude": 12.3000, "longitude": 76.6500, "activation_radius_m": 500, "active": True}
    j2 = {"_id": ObjectId(), "junction_id": "J-FIFO-2", "name": "KR Circle", "latitude": 12.3300, "longitude": 76.6800, "activation_radius_m": 500, "active": True}
    h1 = {"_id": ObjectId(), "id": "H-1", "name": "Apollo BGS", "latitude": 12.2850, "longitude": 76.6500, "address": "Mysuru"}
    h2 = {"_id": ObjectId(), "id": "H-2", "name": "JSS Hospital", "latitude": 12.3000, "longitude": 76.6650, "address": "Mysuru"}

    fake_db = _FakeDB(
        trips=InMemoryCollection(),
        hospitals=InMemoryCollection([h1, h2]),
        junctions=InMemoryCollection([j1, j2]),
    )
    for mod in (main_mod, cis_mod, macs_mod, shs_mod, trips_mod, junction_routes_mod):
        monkeypatch.setattr(mod, "db", fake_db)
    return fake_db


def _make_trip(trip_oid: ObjectId, amb_num: str, j_id: str, j_name: str, j_lat: float, j_lng: float, approach: str, hosp_name: str):
    return {
        "_id": trip_oid,
        "status": "ACTIVE",
        "emergencyActive": True,
        "ambulanceNumber": amb_num,
        "hospitalName": hosp_name,
        "driverId": f"drv-{amb_num}",
        "routeCoordinates": [[j_lat, j_lng]],
        "junctionSequence": [{
            "junction_id": j_id,
            "name": j_name,
            "center": {"latitude": j_lat, "longitude": j_lng},
            "activation_radius_m": 500.0,
            "approach_direction": approach,
            "cleared": False,
        }],
    }


def _auth(role: str, user_id: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_token({'user_id': user_id, 'role': role})}"}


@pytest.mark.asyncio
async def test_fifo_single_junction_conflict_prevents_simultaneous_greens_and_duplicates(fifo_env):
    """TC4, TC5, TC6: FIFO #1 gets GREEN_BLUE only; conflicting directions stay RED; repeated polls don't duplicate."""
    t_a = ObjectId()
    t_b = ObjectId()
    trip_a = _make_trip(t_a, "AMB-A", "J-FIFO-1", "Ramaswamy Circle", 12.3000, 76.6500, "north", "Apollo BGS")
    trip_b = _make_trip(t_b, "AMB-B", "J-FIFO-1", "Ramaswamy Circle", 12.3000, 76.6500, "east", "JSS Hospital")
    fifo_env.trips.docs.extend([trip_a, trip_b])

    # A reaches waiting zone (~330m North of J1)
    res_a = await CorridorIntelligenceService.evaluate_ambulance_progress(trip_a, 12.3030, 76.6500, 40.0, 180)
    assert res_a["priorityStatus"] == "PRIORITY_ACTIVE"
    assert res_a["queuePosition"] == 1
    assert res_a["signalLights"]["north"] == "GREEN_BLUE"
    assert res_a["signalLights"]["east"] == "RED"
    assert res_a["signalLights"]["south"] == "RED"
    assert res_a["signalLights"]["west"] == "RED"

    # B enters waiting zone later (~320m East of J1) — even repeated updates cannot duplicate or steal GREEN
    for _ in range(3):
        res_b = await CorridorIntelligenceService.evaluate_ambulance_progress(trip_b, 12.3000, 76.6530, 40.0, 270)
        assert res_b["priorityStatus"] == "WAITING"
        assert res_b["queuePosition"] == 2
        assert res_b["signalLights"]["north"] == "GREEN_BLUE"
        assert res_b["signalLights"]["east"] == "RED"

    j_state = CorridorIntelligenceService.get_junction_state("J-FIFO-1")
    assert j_state["controlling_trip_id"] == str(t_a)
    assert j_state["waiting_queue"] == [str(t_b)]
    assert trip_b["status"] == "ACTIVE"  # Route NEVER cancelled while waiting!


@pytest.mark.asyncio
async def test_fifo_four_ambulances_clearance_sequential_promotion_and_concurrency(fifo_env):
    """TC7 & Concurrency Lock: 4 ambulances queued sequentially & promoted strictly 1 -> 2 -> 3 -> 4 only after clearance."""
    ids = [ObjectId() for _ in range(4)]
    specs = [("AMB-1", "north"), ("AMB-2", "east"), ("AMB-3", "south"), ("AMB-4", "west")]
    trips = [_make_trip(ids[i], specs[i][0], "J-FIFO-1", "Ramaswamy Circle", 12.3000, 76.6500, specs[i][1], "Hosp") for i in range(4)]
    fifo_env.trips.docs.extend(trips)

    # First register A cleanly so A is definitively #1, then concurrently hit with B, C, D + sequential guarantees
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[0], 12.3025, 76.6500, 40.0, 180)
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[1], 12.3000, 76.6525, 40.0, 270)
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[2], 12.2975, 76.6500, 40.0, 0)
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[3], 12.3000, 76.6475, 40.0, 90)

    # Also hammer concurrently with asyncio.gather to verify per-junction asyncio.Lock prevents corruption/duplicates
    await asyncio.gather(
        CorridorIntelligenceService.evaluate_ambulance_progress(trips[1], 12.3000, 76.6524, 40.0, 270),
        CorridorIntelligenceService.evaluate_ambulance_progress(trips[2], 12.2976, 76.6500, 40.0, 0),
        CorridorIntelligenceService.evaluate_ambulance_progress(trips[3], 12.3000, 76.6476, 40.0, 90),
    )

    state = CorridorIntelligenceService.get_junction_state("J-FIFO-1")
    assert state["controlling_trip_id"] == str(ids[0])
    assert state["waiting_queue"] == [str(ids[1]), str(ids[2]), str(ids[3])]

    # A crosses junction (<85m) then moves >120m South past center (heading=180 -> moving away South)
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[0], 12.3002, 76.6500, 40.0, 180)
    assert state["state"] == SignalState.AMBULANCE_CROSSING
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[0], 12.2980, 76.6500, 40.0, 180)

    # Strictly FIFO #2 (AMB-2 East) promoted with GREEN_BLUE ONLY on East!
    assert state["controlling_trip_id"] == str(ids[1])
    assert state["lights"]["east"] == "GREEN_BLUE"
    assert state["lights"]["north"] == "RED"
    assert state["waiting_queue"] == [str(ids[2]), str(ids[3])]

    # Clear AMB-2 (moves West heading 270 past center), verify AMB-3 (South) promoted!
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[1], 12.3000, 76.6498, 40.0, 270)
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[1], 12.3000, 76.6480, 40.0, 270)
    assert state["controlling_trip_id"] == str(ids[2])
    assert state["lights"]["south"] == "GREEN_BLUE"
    assert state["lights"]["east"] == "RED"

    # Clear AMB-3 -> AMB-4 (West) promoted -> Clear AMB-4 -> Junction NORMAL & idle!
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[2], 12.3002, 76.6500, 40.0, 0)
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[2], 12.3020, 76.6500, 40.0, 0)
    assert state["controlling_trip_id"] == str(ids[3])
    assert state["lights"]["west"] == "GREEN_BLUE"

    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[3], 12.3000, 76.6502, 40.0, 90)
    await CorridorIntelligenceService.evaluate_ambulance_progress(trips[3], 12.3000, 76.6520, 40.0, 90)
    assert state["controlling_trip_id"] is None
    assert state["waiting_queue"] == []
    assert state["state"] == SignalState.NORMAL


@pytest.mark.asyncio
async def test_outside_waiting_zone_cannot_steal_fifo_and_independent_junctions_work(fifo_env):
    """TC3, TC8, TC9: Far ambulance (>650m) stays OUTSIDE_WAITING_ZONE; J1 & J2 run independent FIFO queues."""
    far_id, near_id, other_j_id = ObjectId(), ObjectId(), ObjectId()
    trip_far = _make_trip(far_id, "AMB-FAR", "J-FIFO-1", "Ramaswamy Circle", 12.3000, 76.6500, "south", "H1")
    trip_near = _make_trip(near_id, "AMB-NEAR", "J-FIFO-1", "Ramaswamy Circle", 12.3000, 76.6500, "west", "H2")
    trip_j2 = _make_trip(other_j_id, "AMB-J2", "J-FIFO-2", "KR Circle", 12.3300, 76.6800, "north", "H2")
    fifo_env.trips.docs.extend([trip_far, trip_near, trip_j2])

    # AMB-FAR is 2.2 km away -> MUST NOT enter J-FIFO-1 queue yet
    res_far = await CorridorIntelligenceService.evaluate_ambulance_progress(trip_far, 12.2800, 76.6500, 40.0, 0)
    assert res_far["conflictStatus"] == "OUTSIDE_WAITING_ZONE"
    assert CorridorIntelligenceService.get_junction_state("J-FIFO-1")["controlling_trip_id"] is None

    # AMB-NEAR enters J-FIFO-1 waiting zone (~300m) -> gets FIFO #1 immediately!
    res_near = await CorridorIntelligenceService.evaluate_ambulance_progress(trip_near, 12.3000, 76.6470, 40.0, 90)
    assert res_near["priorityStatus"] == "PRIORITY_ACTIVE"
    assert CorridorIntelligenceService.get_junction_state("J-FIFO-1")["controlling_trip_id"] == str(near_id)

    # AMB-J2 enters J-FIFO-2 independently -> gets J2 FIFO #1 without interfering with J1!
    res_j2 = await CorridorIntelligenceService.evaluate_ambulance_progress(trip_j2, 12.3325, 76.6800, 40.0, 180)
    assert res_j2["priorityStatus"] == "PRIORITY_ACTIVE"
    assert CorridorIntelligenceService.get_junction_state("J-FIFO-2")["controlling_trip_id"] == str(other_j_id)
    assert CorridorIntelligenceService.get_junction_state("J-FIFO-1")["controlling_trip_id"] == str(near_id)


@pytest.mark.asyncio
async def test_cancellation_hospital_change_gps_loss_and_queue_api(fifo_env):
    """TC10, TC11, TC12: Cancellation, hospital diversion, GPS-loss eviction & /coordination/queues API."""
    id_a, id_b, id_c = ObjectId(), ObjectId(), ObjectId()
    trip_a = _make_trip(id_a, "AMB-A", "J-FIFO-1", "Ramaswamy Circle", 12.3000, 76.6500, "north", "H1")
    trip_b = _make_trip(id_b, "AMB-B", "J-FIFO-1", "Ramaswamy Circle", 12.3000, 76.6500, "east", "H2")
    trip_c = _make_trip(id_c, "AMB-C", "J-FIFO-1", "Ramaswamy Circle", 12.3000, 76.6500, "south", "H1")
    fifo_env.trips.docs.extend([trip_a, trip_b, trip_c])

    await CorridorIntelligenceService.evaluate_ambulance_progress(trip_a, 12.3025, 76.6500, 40.0, 180)
    await CorridorIntelligenceService.evaluate_ambulance_progress(trip_b, 12.3000, 76.6525, 40.0, 270)
    await CorridorIntelligenceService.evaluate_ambulance_progress(trip_c, 12.2975, 76.6500, 40.0, 0)

    # API GET /api/junctions/coordination/queues exposes full FIFO order [AMB-A, AMB-B, AMB-C]
    transport = ASGITransport(app=main_mod.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        q_resp = await client.get("/api/junctions/coordination/queues", headers=_auth("tmc-operator", "tmc-1"))
        assert q_resp.status_code == 200
        q_data = q_resp.json()["junctions"][0]["queue"]
        assert [entry["ambulance_id"] for entry in q_data] == ["AMB-A", "AMB-B", "AMB-C"]

        denied = await client.post("/api/trip/cancel", headers=_auth("driver", "drv-AMB-B"), json={"tripId": str(id_a)})
        assert denied.status_code == 400
        assert CorridorIntelligenceService.get_junction_state("J-FIFO-1")["controlling_trip_id"] == str(id_a)

        # Scenario 10: AMB-A cancels trip via POST /api/trip/cancel -> AMB-B promoted automatically!
        cancel_resp = await client.post("/api/trip/cancel", headers=_auth("driver", "drv-AMB-A"), json={"tripId": str(id_a)})
        assert cancel_resp.status_code == 200
        assert CorridorIntelligenceService.get_junction_state("J-FIFO-1")["controlling_trip_id"] == str(id_b)
        assert CorridorIntelligenceService.get_junction_state("J-FIFO-1")["lights"]["east"] == "GREEN_BLUE"

        # Scenario 11: AMB-B changes hospital away from J-FIFO-1 -> AMB-C promoted immediately!
        chg_resp = await client.post(
            "/api/trip/change-hospital",
            headers=_auth("driver", "drv-AMB-B"),
            json={
                "tripId": str(id_b),
                "hospitalId": "H-2",
                "hospitalName": "JSS Hospital",
                "destination": {"latitude": 12.3300, "longitude": 76.6800},
                "routeCoordinates": [[12.3300, 76.6800], [12.3350, 76.6850]],
            },
        )
        assert chg_resp.status_code == 200
        assert CorridorIntelligenceService.get_junction_state("J-FIFO-1")["controlling_trip_id"] == str(id_c)

    # Scenario 12: GPS loss on controller AMB-C -> new arrival AMB-D evicts stale AMB-C and advances cleanly
    id_d = ObjectId()
    trip_d = _make_trip(id_d, "AMB-D", "J-FIFO-1", "Ramaswamy Circle", 12.3000, 76.6500, "west", "H1")
    fifo_env.trips.docs.append(trip_d)

    state = CorridorIntelligenceService.get_junction_state("J-FIFO-1")
    state["fifo_entries"][str(id_c)]["last_seen_at"] -= 120.0  # Simulate 120s GPS dropout > 45s timeout

    res_d = await CorridorIntelligenceService.evaluate_ambulance_progress(trip_d, 12.3000, 76.6475, 40.0, 90)
    assert res_d["priorityStatus"] == "PRIORITY_ACTIVE"
    assert state["controlling_trip_id"] == str(id_d)
    assert state["lights"]["west"] == "GREEN_BLUE"
    assert state["lights"]["south"] == "RED"
