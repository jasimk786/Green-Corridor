from fastapi import APIRouter
from math import radians, sin, cos, sqrt, atan2
from app.database.mongodb import db
from app.utils.serializers import doc_to_dict
import httpx
import logging

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/map")


def calculate_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371.0
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    c = 2 * atan2(sqrt(a), sqrt(1 - a))
    return round(R * c, 2)


@router.get("/nearby-hospitals")
async def nearby_hospitals(latitude: float, longitude: float):
    """Return verified hospitals within proximity of the given location."""
    docs = await db.hospitals.find({"status": "VERIFIED"}).to_list(length=200)
    result = []
    for d in docs:
        item = doc_to_dict(d)
        h_lat = item.get("latitude")
        h_lng = item.get("longitude")
        dist = None
        dur = None
        if h_lat is not None and h_lng is not None:
            try:
                dist = calculate_distance_km(latitude, longitude, float(h_lat), float(h_lng))
                dur = f"{max(1, int(dist / 40.0 * 60))} mins"
            except (ValueError, TypeError):
                dist = None
        result.append({
            "id": str(item.get("id") or item.get("_id")),
            "name": item.get("name", "Unknown Hospital"),
            "address": item.get("address", ""),
            "latitude": float(h_lat) if h_lat else latitude,
            "longitude": float(h_lng) if h_lng else longitude,
            "distance": dist,
            "duration": dur,
        })
    result.sort(key=lambda x: x["distance"] if x["distance"] is not None else 999999)
    return result


@router.get("/route")
async def route(originLat: float, originLng: float, destLat: float, destLng: float):
    """Calculate actual road navigation route using OSRM with fallback."""
    # Try public OSRM engine for actual road geometry
    url = f"https://router.project-osrm.org/route/v1/driving/{originLng},{originLat};{destLng},{destLat}?overview=full&geometries=geojson"
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(url)
            if resp.status_code == 200:
                data = resp.json()
                if data.get("routes") and len(data["routes"]) > 0:
                    r = data["routes"][0]
                    dist_km = round(float(r.get("distance", 0)) / 1000.0, 2)
                    dur_min = round(float(r.get("duration", 0)) / 60.0, 1)
                    coords = [[lat, lng] for lng, lat in r.get("geometry", {}).get("coordinates", [])]
                    return {
                        "coordinates": coords,
                        "distanceKm": dist_km,
                        "durationMin": dur_min,
                        "distance": f"{dist_km} km",
                        "duration": f"{max(1, int(dur_min))} mins",
                        "engine": "OSRM Road Network",
                        "steps": []
                    }
    except Exception as e:
        logger.warning(f"OSRM road routing fallback: {e}")

    # Fallback straight-line calculation if third-party directions are unavailable
    dist = calculate_distance_km(originLat, originLng, destLat, destLng)
    dur = f"{max(1, int(dist / 35.0 * 60))} mins"
    return {
        "coordinates": [[originLat, originLng], [destLat, destLng]],
        "distanceKm": dist,
        "durationMin": max(1.0, round((dist / 35.0) * 60, 1)),
        "distance": f"{dist} km",
        "duration": dur,
        "engine": "Direct Trajectory",
        "steps": []
    }
