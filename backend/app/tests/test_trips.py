import pytest
from unittest.mock import AsyncMock, MagicMock
from bson import ObjectId
from fastapi import HTTPException
import app.trips.trip_routes as trip_routes
from app.trips.trip_routes import start_trip, TripStartPayload

mock_db = MagicMock()
mock_db.trips = AsyncMock()
mock_db.users = AsyncMock()
mock_db.drivers = AsyncMock()
mock_db.ambulances = AsyncMock()
trip_routes.db = mock_db

class MockRequest:
    def __init__(self, role="medical-officer"):
        self.state = MagicMock()
        self.state.user_id = "test_user_id"
        self.state.role = role

@pytest.mark.asyncio
async def test_start_trip_duplicate_prevention():
    payload = TripStartPayload(
        hospitalId="hosp1",
        latitude=10.0,
        longitude=20.0,
        driverId="driver1"
    )
    request = MockRequest()
    
    # Mock driver is active
    mock_db.drivers.find_one.return_value = {"_id": ObjectId(), "status": "ACTIVE", "assignedAmbulanceId": "amb1"}
    # Mock duplicate trip exists
    mock_db.trips.find_one.return_value = {"_id": ObjectId(), "status": "ACTIVE"}
    
    with pytest.raises(HTTPException) as exc:
        await start_trip(payload, request)
    assert exc.value.status_code == 409
    assert "Driver already has an active trip" in exc.value.detail


@pytest.mark.asyncio
async def test_end_trip_requires_active():
    from app.trips.trip_routes import end_trip, TripEndPayload
    payload = TripEndPayload(tripId=str(ObjectId()))
    request = MockRequest()

    # Mock no modified document (trip not active or not found)
    update_result = MagicMock()
    update_result.modified_count = 0
    mock_db.trips.update_one.return_value = update_result

    with pytest.raises(HTTPException) as exc:
        await end_trip(payload, request)
    assert exc.value.status_code == 400
    assert "Active trip not found or already completed" in exc.value.detail


@pytest.mark.asyncio
async def test_cancel_trip_requires_active():
    from app.trips.trip_routes import cancel_trip, TripEndPayload
    payload = TripEndPayload(tripId=str(ObjectId()))
    request = MockRequest()

    update_result = MagicMock()
    update_result.modified_count = 0
    mock_db.trips.update_one.return_value = update_result

    with pytest.raises(HTTPException) as exc:
        await cancel_trip(payload, request)
    assert exc.value.status_code == 400
    assert "Active trip not found or already completed/cancelled" in exc.value.detail
