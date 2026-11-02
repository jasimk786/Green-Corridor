import pytest
from unittest.mock import AsyncMock, patch, MagicMock
from bson import ObjectId
from datetime import datetime

from app.services.misuse_detection_service import (
    calculate_distance_km,
    min_distance_to_polyline_km,
    MisuseDetectionService,
)

def test_distance_calculations():
    # Mysuru coordinates
    lat1, lon1 = 12.3025, 76.6335  # Kamakshi Hospital
    lat2, lon2 = 12.2982, 76.6385  # Apollo BGS Hospital
    dist = calculate_distance_km(lat1, lon1, lat2, lon2)
    assert 0.4 < dist < 1.0  # Approx 0.73 km

def test_min_distance_to_polyline():
    # Straight line from (12.30, 76.60) to (12.30, 76.70)
    polyline = [[12.30, 76.60], [12.30, 76.70]]
    
    # Point directly on the line
    on_route = min_distance_to_polyline_km(12.30, 76.65, polyline)
    assert on_route < 0.05
    
    # Point ~1.1km north of line (0.01 deg lat ~ 1.11 km)
    off_route = min_distance_to_polyline_km(12.31, 76.65, polyline)
    assert 0.9 < off_route < 1.3

@pytest.mark.asyncio
async def test_gps_accuracy_filtering():
    trip = {
        "_id": ObjectId(),
        "ambulanceNumber": "KA-09-EM-108",
        "approvedRouteCoordinates": [[12.30, 76.60], [12.30, 76.70]],
        "destination": {"latitude": 12.30, "longitude": 76.70},
        "hospitalId": str(ObjectId()),
    }
    # Unreliable GPS (> 85m accuracy) should return None without generating false violation
    result = await MisuseDetectionService.analyze_location_update(
        trip=trip,
        latitude=12.35, # Far off route
        longitude=76.65,
        gps_accuracy_m=120.0,
        speed_kmh=40.0,
    )
    assert result is None

@pytest.mark.asyncio
async def test_route_deviation_detection_triggers():
    mock_trip_id = ObjectId()
    trip = {
        "_id": mock_trip_id,
        "ambulanceNumber": "KA-09-EM-108",
        "driverId": "DRV-001",
        "driverName": "Ramesh Kumar",
        "hospitalName": "Mission Hospital",
        "approvedRouteCoordinates": [[12.3000, 76.6000], [12.3000, 76.7000]],
        "destination": {"latitude": 12.3000, "longitude": 76.7000},
        "hospitalId": str(ObjectId()),
        "hasViolations": False,
    }
    
    with patch("app.services.misuse_detection_service.db") as mock_db, \
         patch("app.services.misuse_detection_service.broadcaster.broadcast", new_callable=AsyncMock) as mock_broadcast:
        
        mock_db.ambulance_violations.find_one = AsyncMock(return_value=None)
        mock_db.ambulance_violations.insert_one = AsyncMock()
        mock_db.trips.update_one = AsyncMock()
        mock_db.hospitals.find = MagicMock()
        mock_db.hospitals.find.return_value.limit.return_value.to_list = AsyncMock(return_value=[])
        
        # 0.02 deg off route is ~2.2 km -> MEDIUM/HIGH deviation
        result = await MisuseDetectionService.analyze_location_update(
            trip=trip,
            latitude=12.3200,
            longitude=76.6500,
            gps_accuracy_m=15.0,
            speed_kmh=35.0,
        )
        
        assert result is not None
        assert result["alertType"] == "UNAUTHORIZED_ROUTE_DEVIATION"
        assert result["severity"] in {"MEDIUM", "HIGH"}
        mock_db.ambulance_violations.insert_one.assert_called_once()
        mock_broadcast.assert_called_once()

