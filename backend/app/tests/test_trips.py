import pytest
from unittest.mock import AsyncMock, MagicMock
from bson import ObjectId
from fastapi import HTTPException
import app.trips.trip_routes as trip_routes
from app.trips.trip_routes import start_trip, end_trip, cancel_trip, TripStartPayload, TripEndPayload

mock_db = MagicMock()
mock_db.trips = AsyncMock()
mock_db.users = AsyncMock()
mock_db.drivers = AsyncMock()
mock_db.ambulances = AsyncMock()
mock_db.hospitals = AsyncMock()
mock_db.medical_officers = AsyncMock()
mock_db.trip_locations = AsyncMock()
mock_db.audit_logs = AsyncMock()

@pytest.fixture(autouse=True)
def isolate_trip_db(monkeypatch):
    monkeypatch.setattr(trip_routes, "db", mock_db)

class MockRequest:
    def __init__(self, role="medical-officer"):
        self.state = MagicMock()
        self.state.user_id = str(ObjectId())
        self.state.role = role

@pytest.mark.asyncio
async def test_start_trip_success():
    payload = TripStartPayload(
        hospitalId=str(ObjectId()),
        latitude=12.2958,
        longitude=76.6394,
        driverId=str(ObjectId()),
        hospitalName="Test Hospital",
        ambulanceNumber="KA-09-EM-108"
    )
    request = MockRequest()
    
    mock_db.drivers.find_one.return_value = {"_id": ObjectId(), "status": "ACTIVE", "name": "Driver 1", "driverId": "DRV-001"}
    mock_db.hospitals.find_one.return_value = {"_id": ObjectId(), "name": "Test Hospital", "status": "VERIFIED"}
    mock_db.medical_officers.find_one.return_value = {"_id": ObjectId(), "name": "Dr. MO", "status": "ACTIVE"}
    mock_db.ambulances.find_one.return_value = {"vehicleNumber": "KA-09-EM-108", "vehicleType": "ALS"}
    
    insert_res = MagicMock()
    insert_res.inserted_id = ObjectId()
    mock_db.trips.insert_one.return_value = insert_res

    res = await start_trip(payload, request)
    assert res is not None
    assert res["status"] == "ACTIVE"
    assert res["hospitalName"] == "Test Hospital"

@pytest.mark.asyncio
async def test_end_trip_not_found():
    payload = TripEndPayload(tripId=str(ObjectId()))
    request = MockRequest()

    mock_db.trips.find_one.return_value = None

    with pytest.raises(HTTPException) as exc:
        await end_trip(payload, request)
    assert exc.value.status_code == 404
    assert "Trip not found" in exc.value.detail

@pytest.mark.asyncio
async def test_cancel_trip_requires_active(monkeypatch):
    release = AsyncMock()
    monkeypatch.setattr(trip_routes, "_release_trip_corridor_resources", release)
    payload = TripEndPayload(tripId=str(ObjectId()))
    request = MockRequest()

    mock_db.trips.find_one_and_update.return_value = None

    with pytest.raises(HTTPException) as exc:
        await cancel_trip(payload, request)
    release.assert_not_awaited()
    assert exc.value.status_code == 400
    assert "Active trip not found or already completed/cancelled" in exc.value.detail


@pytest.mark.asyncio
async def test_completion_lost_race_has_no_side_effects(monkeypatch):
    release, sync = AsyncMock(), AsyncMock()
    monkeypatch.setattr(trip_routes, "_release_trip_corridor_resources", release)
    monkeypatch.setattr(trip_routes, "_sync_ambulance_availability", sync)
    oid = ObjectId()
    mock_db.trips.find_one.return_value = {"_id": oid, "status": "ACTIVE"}
    mock_db.trips.update_one.return_value = MagicMock(modified_count=0)
    with pytest.raises(HTTPException) as exc:
        await end_trip(TripEndPayload(tripId=str(oid)), MockRequest("admin"))
    assert exc.value.status_code == 409
    assert mock_db.trips.update_one.await_args.args[0] == {"_id": oid, "status": "ACTIVE"}
    release.assert_not_awaited()
    sync.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize("state,request_id", [("APPROVED", "a"), ("PENDING_MO_APPROVAL", "b")])
async def test_duplicate_or_stale_destination_decision(state, request_id):
    mock_db.trips.find_one.return_value = {
        "_id": ObjectId(), "pendingDestinationChange": {"status": state, "requestId": "a"}
    }
    mock_db.trips.update_one.reset_mock()
    decision = trip_routes.DestinationChangeDecisionPayload(
        tripId=str(ObjectId()), requestId=request_id, approved=False
    )
    with pytest.raises(HTTPException) as exc:
        await trip_routes.decide_destination_change(decision, MockRequest())
    assert exc.value.status_code in (400, 409)
    mock_db.trips.update_one.assert_not_awaited()
