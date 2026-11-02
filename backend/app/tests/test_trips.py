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
trip_routes.db = mock_db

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
async def test_cancel_trip_requires_active():
    payload = TripEndPayload(tripId=str(ObjectId()))
    request = MockRequest()

    update_result = MagicMock()
    update_result.modified_count = 0
    mock_db.trips.update_one.return_value = update_result

    with pytest.raises(HTTPException) as exc:
        await cancel_trip(payload, request)
    assert exc.value.status_code == 400
    assert "Active trip not found or already completed/cancelled" in exc.value.detail
