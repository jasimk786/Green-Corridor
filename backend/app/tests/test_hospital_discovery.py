# -*- coding: utf-8 -*-
"""Comprehensive tests for Hospital Discovery, Overpass Integration, and Spatial Caching."""

import pytest
from httpx import AsyncClient, ASGITransport

from app.main import app
from app.services.hospital_discovery_service import (
    HospitalDiscoveryService,
    calculate_haversine_km,
    is_valid_coordinate,
    classify_hospital_type,
    format_address,
)


def _sample_overpass_elements():
    elements = [
        {
            "type": "node",
            "id": 800001,
            "lat": 12.2982,
            "lon": 76.6385,
            "tags": {"name": "Apollo BGS Super Speciality Hospital", "amenity": "hospital", "addr:city": "Mysuru"},
        },
        {
            "type": "node",
            "id": 800002,
            "lat": 12.3052,
            "lon": 76.6552,
            "tags": {"name": "Government K.R. Hospital", "amenity": "hospital", "operator:type": "government", "addr:city": "Mysuru"},
        },
        {
            "type": "way",
            "id": 800003,
            "center": {"lat": 12.3150, "lon": 76.6480},
            "tags": {"name": "Government Cheluvamba Hospital", "amenity": "hospital", "operator:type": "government", "addr:city": "Mysuru"},
        },
    ]
    for i in range(4, 33):
        elements.append({
            "type": "node",
            "id": 800000 + i,
            "lat": round(12.255 + (i // 6) * 0.015, 6),
            "lon": round(76.595 + (i % 6) * 0.015, 6),
            "tags": {
                "name": f"Mysuru Medical Centre {i}",
                "amenity": "hospital",
                "addr:street": f"Ring Road Sector {i}",
                "addr:city": "Mysuru",
            },
        })
    return elements


@pytest.fixture(autouse=True)
def mock_overpass_discovery(monkeypatch):
    """Avoid flaky external Overpass HTTP 502 rate-limits in CI runners."""
    async def _mock_query(*args, **kwargs):
        return _sample_overpass_elements()

    monkeypatch.setattr(HospitalDiscoveryService, "query_overpass_elements", _mock_query)


def test_haversine_distance():
    """Verify geodesic Haversine distance calculation."""
    # Distance between NIE Mysore (12.2857, 76.6430) and Apollo BGS (12.2982, 76.6385) ~1.46 km
    d = calculate_haversine_km(12.2857, 76.6430, 12.2982, 76.6385)
    assert 1.3 <= d <= 1.6
    # Same point distance should be 0.0
    assert calculate_haversine_km(12.2857, 76.6430, 12.2857, 76.6430) == 0.0


def test_coordinate_validation():
    """Verify coordinate validity checks."""
    assert is_valid_coordinate(12.2857, 76.6430) is True
    assert is_valid_coordinate("12.2857", "76.6430") is True
    # Null island (0, 0)
    assert is_valid_coordinate(0.0, 0.0) is False
    assert is_valid_coordinate(None, 76.6430) is False
    assert is_valid_coordinate(12.2857, "invalid") is False
    # Out of bounds
    assert is_valid_coordinate(95.0, 76.6430) is False
    assert is_valid_coordinate(12.2857, 190.0) is False


def test_hospital_type_classification():
    """Verify classification of various healthcare facility types from OSM tags and names."""
    assert classify_hospital_type({}, "Apollo BGS Super Speciality Hospital") == "Multi-Speciality Hospital"
    assert classify_hospital_type({}, "K.R. Hospital (Govt)") == "Government Hospital"
    assert classify_hospital_type({"operator:type": "government"}, "Civil Hospital") == "Government Hospital"
    assert classify_hospital_type({"amenity": "clinic"}, "Ashoka Clinic") == "Clinic & Healthcare Centre"
    assert classify_hospital_type({"healthcare": "clinic"}, "Community Health Centre") == "Clinic & Healthcare Centre"
    assert classify_hospital_type({"amenity": "doctors"}, "Dr. Kumar Practice") == "Doctor / Medical Practice"
    assert classify_hospital_type({"operator:type": "private"}, "City Healthcare") == "Private Hospital"
    assert classify_hospital_type({"amenity": "hospital"}, "St. Joseph's Hospital") == "General Hospital"


def test_osm_element_parsing():
    """Verify parsing of node, way, and relation objects with center calculation."""
    # Node element with direct lat/lon
    node_el = {
        "type": "node",
        "id": 12345,
        "lat": 12.3000,
        "lon": 76.6500,
        "tags": {
            "name": "Cauvery Heart Hospital",
            "amenity": "hospital",
            "addr:street": "Bannur Road",
            "phone": "+91 821 2470000",
            "emergency": "yes",
        }
    }
    parsed_node = HospitalDiscoveryService.parse_osm_element(node_el)
    assert parsed_node is not None
    assert parsed_node["name"] == "Cauvery Heart Hospital"
    assert parsed_node["latitude"] == 12.3000
    assert parsed_node["longitude"] == 76.6500
    assert parsed_node["phone"] == "+91 821 2470000"
    assert parsed_node["emergency"] is True
    assert parsed_node["osm_type"] == "node"

    # Way/Relation element with center lat/lon
    way_el = {
        "type": "way",
        "id": 67890,
        "center": {"lat": 12.3150, "lon": 76.6480},
        "tags": {
            "name": "Government Cheluvamba Hospital",
            "amenity": "hospital",
            "operator:type": "government",
        }
    }
    parsed_way = HospitalDiscoveryService.parse_osm_element(way_el)
    assert parsed_way is not None
    assert parsed_way["name"] == "Government Cheluvamba Hospital"
    assert parsed_way["latitude"] == 12.3150
    assert parsed_way["longitude"] == 76.6480
    assert parsed_way["type"] == "Government Hospital"

    # Unnamed element fallback
    unnamed_el = {
        "type": "node",
        "id": 99999,
        "lat": 12.2900,
        "lon": 76.6400,
        "tags": {"amenity": "clinic"}
    }
    parsed_unnamed = HospitalDiscoveryService.parse_osm_element(unnamed_el)
    assert parsed_unnamed is not None
    assert parsed_unnamed["name"] == "Unnamed Medical Facility"


@pytest.mark.asyncio
async def test_get_all_hospitals_no_25_limit():
    """Verify that get_all_hospitals returns all hospitals and is not restricted to 25."""
    hospitals, total = await HospitalDiscoveryService.get_all_hospitals(
        latitude=12.2958,
        longitude=76.6394,
        radius_km=25.0,
        limit=500,
        force_refresh=False
    )
    assert total > 25, f"Expected total hospitals > 25, got {total}"
    assert len(hospitals) > 25, f"Expected returned hospitals > 25, got {len(hospitals)}"
    
    # Verify every returned hospital has non-zero finite coordinates
    for h in hospitals:
        assert is_valid_coordinate(h["latitude"], h["longitude"]) is True
        assert h["name"] is not None and len(h["name"].strip()) > 0
        assert h["straightLineDistanceKm"] >= 0.0
        assert h["roadDistanceKm"] >= h["straightLineDistanceKm"]


@pytest.mark.asyncio
async def test_hospital_search_filter():
    """Verify filtering hospitals by search keyword."""
    hospitals, total = await HospitalDiscoveryService.get_all_hospitals(
        latitude=12.2958,
        longitude=76.6394,
        radius_km=25.0,
        search="Apollo",
        limit=50,
        force_refresh=False
    )
    assert len(hospitals) >= 1
    for h in hospitals:
        assert "apollo" in h["name"].lower() or "apollo" in h["address"].lower()


@pytest.mark.asyncio
async def test_hospital_category_filter():
    """Verify filtering hospitals by type: GOVT, CLINIC, etc."""
    govt_hospitals, _ = await HospitalDiscoveryService.get_all_hospitals(
        latitude=12.2958,
        longitude=76.6394,
        radius_km=25.0,
        hospital_type="GOVT",
        limit=50,
        force_refresh=False
    )
    assert len(govt_hospitals) >= 1
    for h in govt_hospitals:
        assert "govt" in h["type"].lower() or "government" in h["type"].lower()


@pytest.mark.asyncio
async def test_dynamic_hospitals_api_endpoint():
    """Verify the /api/map/dynamic-hospitals endpoint returns 200 with total headers."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        res = await ac.get("/api/map/dynamic-hospitals?latitude=12.2958&longitude=76.6394&radiusKm=25")
        assert res.status_code == 200
        data = res.json()
        assert isinstance(data, list)
        assert len(data) > 25
        assert "X-Total-Count" in res.headers
        total_count = int(res.headers["X-Total-Count"])
        assert total_count > 25

