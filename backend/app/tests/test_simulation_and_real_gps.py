# -*- coding: utf-8 -*-
"""Backend integration tests for Simulation vs Real GPS Mode, GPS Reliability, FIFO & Multi-User Broadcast Sync."""

from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from bson import ObjectId
import pytest
from httpx import ASGITransport, AsyncClient

import app.main as main_mod
import app.services.corridor_intelligence_service as cis_mod
import app.services.system_health_service as shs_mod
import app.trips.trip_routes as trips_mod
import app.users.user_routes as users_mod
from app.services.corridor_intelligence_service import CorridorIntelligenceService
from app.utils.security import create_token


def _matches(doc: dict, flt: dict | None) -> bool:
    if not flt:
        return True
    for k, exp in flt.items():
        if k == "$or":
            if not any(_matches(doc, sub) for sub in exp):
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
        items = [d for d in self.docs if _matches(d, flt)]
        if kwargs.get("sort"):
            s = kwargs["sort"][0]
            items.sort(key=lambda d: (d.get(s[0]) is None, str(d.get(s[0]) or "")), reverse=(s[1] == -1))
            return dict(items[0]) if items else None
        return dict(items[-1]) if items else None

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
def sim_gps_env(monkeypatch):
    CorridorIntelligenceService._junction_states.clear()
    CorridorIntelligenceService._junction_locks.clear()
    shs_mod.SystemHealthService._ambulance_health.clear()
    shs_mod.SystemHealthService._junction_health.clear()

    hosp_id = ObjectId()
    j1 = {
        "_id": ObjectId(),
        "junction_id": "J-MODE-1",
        "name": "Central Circle",
        "latitude": 12.3000,
        "longitude": 76.6500,
        "activation_radius_m": 500,
        "active": True,
    }
    fake_db = _FakeDB(
        trips=InMemoryCollection(),
        hospitals=InMemoryCollection([{"_id": hosp_id, "id": str(hosp_id), "name": "Apollo BGS", "latitude": 12.3150, "longitude": 76.6500, "address": "Mysuru"}]),
        junctions=InMemoryCollection([j1]),
    )
    for mod in (main_mod, trips_mod, users_mod, cis_mod, shs_mod):
        monkeypatch.setattr(mod, "db", fake_db)
    fake_db._hosp_id = str(hosp_id)
    return fake_db


def _auth(role: str, user_id: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_token({'user_id': user_id, 'role': role})}"}


@pytest.mark.asyncio
async def test_real_gps_rejects_stale_poor_jump_and_never_overwritten_by_simulation(sim_gps_env):
    """Scenarios 3, 5, 9: Out-of-order, poor-accuracy, teleport GPS rejected; simulation cannot overwrite active hardware REAL_GPS."""
    trip_oid = ObjectId()
    sim_gps_env.trips.docs.append({
        "_id": trip_oid,
        "status": "ACTIVE",
        "emergencyActive": True,
        "ambulanceNumber": "AMB-HW-1",
        "driverId": "drv-1",
        "hospitalName": "Apollo BGS",
        "destination": {"latitude": 12.3150, "longitude": 76.6500},
        "movementMode": "REAL_GPS",
        "lastLocation": {
            "latitude": 12.2950,
            "longitude": 76.6500,
            "timestamp": 100_000,
            "movementMode": "REAL_GPS",
            "source": "esp32-websocket",
        },
        "distanceTravelledKm": 0.5,
        "routeCoordinates": [[12.2900, 76.6500], [12.3000, 76.6500], [12.3150, 76.6500]],
    })

    transport = ASGITransport(app=main_mod.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Stale out-of-order GPS timestamp rejected
        stale = await client.post(
            "/api/trip/location-update",
            headers=_auth("driver", "drv-1"),
            json={"tripId": str(trip_oid), "latitude": 12.2910, "longitude": 76.6500, "timestamp": 90_000, "movementMode": "REAL_GPS"},
        )
        assert stale.status_code == 200
        assert stale.json().get("ignored") is True
        assert stale.json().get("reason") == "STALE_TIMESTAMP"

        # 2. Poor accuracy (>250m) rejected without overwriting last confirmed location
        poor = await client.post(
            "/api/trip/location-update",
            headers=_auth("driver", "drv-1"),
            json={"tripId": str(trip_oid), "latitude": 12.3050, "longitude": 76.6550, "timestamp": 102_000, "gpsAccuracyM": 450, "movementMode": "REAL_GPS"},
        )
        assert poor.json().get("ignored") is True
        assert poor.json().get("reason") == "POOR_GPS_ACCURACY"

        # 3. Unrealistic teleport (>220 km/h in 2s) rejected
        jump = await client.post(
            "/api/trip/location-update",
            headers=_auth("driver", "drv-1"),
            json={"tripId": str(trip_oid), "latitude": 12.3800, "longitude": 76.6500, "timestamp": 102_000, "gpsAccuracyM": 8, "movementMode": "REAL_GPS"},
        )
        assert jump.json().get("ignored") is True
        assert jump.json().get("reason") == "UNREALISTIC_GPS_JUMP"

        # 4. Simulation update NEVER overwrites an active hardware REAL_GPS session
        sim_hijack = await client.post(
            "/api/trip/location-update",
            headers=_auth("driver", "drv-1"),
            json={"tripId": str(trip_oid), "latitude": 12.2990, "longitude": 76.6500, "timestamp": 104_000, "movementMode": "SIMULATION"},
        )
        assert sim_hijack.json().get("ignored") is True
        assert sim_hijack.json().get("reason") == "REAL_GPS_PRIORITY"

        # 5. Valid genuine REAL_GPS progress accepted, broadcasts mode/heading/speed, and advances cumulative distance
        with patch.object(trips_mod.broadcaster, "broadcast", new_callable=AsyncMock) as mock_bcast:
            valid = await client.post(
                "/api/trip/location-update",
                headers=_auth("driver", "drv-1"),
                json={"tripId": str(trip_oid), "latitude": 12.2975, "longitude": 76.6500, "timestamp": 125_000, "gpsAccuracyM": 6, "speedKmh": 40, "movementMode": "REAL_GPS"},
            )
        assert valid.status_code == 200
        body = valid.json()
        assert body["movementMode"] == "REAL_GPS"
        assert body["speedKmh"] == 40
        assert body["distanceTravelledKm"] > 0.5
        assert body["heading"] == 0 or body["heading"] == 360
        assert mock_bcast.await_count >= 1


@pytest.mark.asyncio
async def test_simulated_and_real_gps_ambulances_run_concurrently_and_trigger_fifo(sim_gps_env):
    """Scenarios 4, 11, 12, 13: One SIMULATION trip + one REAL_GPS trip stay independent & coordinate FIFO at shared junction."""
    sim_id = ObjectId()
    real_id = ObjectId()
    now_ms = int(datetime.utcnow().timestamp() * 1000)

    sim_gps_env.trips.docs.extend([
        {
            "_id": sim_id,
            "status": "ACTIVE",
            "emergencyActive": True,
            "ambulanceNumber": "AMB-SIM-01",
            "driverId": "drv-sim",
            "driverName": "Sim Driver",
            "hospitalName": "Apollo BGS",
            "destination": {"latitude": 12.3150, "longitude": 76.6500},
            "startedAt": datetime.utcnow(),
            "routeCoordinates": [[12.2900, 76.6500], [12.3000, 76.6500], [12.3150, 76.6500]],
        },
        {
            "_id": real_id,
            "status": "ACTIVE",
            "emergencyActive": True,
            "ambulanceNumber": "AMB-REAL-02",
            "driverId": "drv-real",
            "driverName": "Real Driver",
            "hospitalName": "Apollo BGS",
            "destination": {"latitude": 12.3000, "longitude": 76.6650},
            "startedAt": datetime.utcnow(),
            "routeCoordinates": [[12.3000, 76.6400], [12.3000, 76.6500], [12.3000, 76.6650]],
        },
    ])

    transport = ASGITransport(app=main_mod.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Simulation ambulance enters J-MODE-1 waiting zone first (~270m South, heading North)
        r_sim = await client.post(
            "/api/trip/location-update",
            headers=_auth("driver", "drv-sim"),
            json={
                "tripId": str(sim_id),
                "latitude": 12.2975,
                "longitude": 76.6500,
                "timestamp": now_ms,
                "speedKmh": 44,
                "heading": 0,
                "movementMode": "SIMULATION",
            },
        )
        assert r_sim.status_code == 200

        # 2. Real GPS ambulance enters J-MODE-1 waiting zone second (~270m West, heading East)
        r_real = await client.post(
            "/api/trip/location-update",
            headers=_auth("driver", "drv-real"),
            json={
                "tripId": str(real_id),
                "latitude": 12.3000,
                "longitude": 76.6475,
                "timestamp": now_ms + 1000,
                "speedKmh": 38,
                "heading": 90,
                "gpsAccuracyM": 7,
                "movementMode": "REAL_GPS",
            },
        )
        assert r_real.status_code == 200

        # Verify FIFO order strictly gives FIFO #1 to SIM, queues REAL #2 while both routes remain ACTIVE
        j_state = CorridorIntelligenceService.get_junction_state("J-MODE-1")
        assert j_state["controlling_trip_id"] == str(sim_id)
        assert j_state["waiting_queue"] == [str(real_id)]
        assert j_state["lights"]["north"] == "GREEN_BLUE"
        assert j_state["lights"]["east"] == "RED"

        # Multiple connected dashboard consumers query live-ambulances & get consistent independent positions + modes
        live = await client.get("/api/admin/live-ambulances", headers=_auth("admin", "adm-1"))
        assert live.status_code == 200
        by_trip = {item["tripId"]: item for item in live.json()}
        assert set(by_trip.keys()) == {str(sim_id), str(real_id)}
        assert by_trip[str(sim_id)]["movementMode"] == "SIMULATION"
        assert by_trip[str(real_id)]["movementMode"] == "REAL_GPS"

        # Clear SIM past junction (>120m North) -> REAL_GPS ambulance automatically promoted to GREEN_BLUE!
        await client.post(
            "/api/trip/location-update",
            headers=_auth("driver", "drv-sim"),
            json={"tripId": str(sim_id), "latitude": 12.3020, "longitude": 76.6500, "timestamp": now_ms + 3000, "speedKmh": 44, "heading": 0, "movementMode": "SIMULATION"},
        )
        assert j_state["controlling_trip_id"] == str(real_id)
        assert j_state["lights"]["east"] == "GREEN_BLUE"
        assert j_state["lights"]["north"] == "RED"
