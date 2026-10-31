from fastapi import APIRouter
from math import radians, sin, cos, sqrt, atan2
from app.database.mongodb import db
from app.utils.serializers import doc_to_dict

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
    # Fallback straight-line calculation if third-party directions are unavailable
    dist = calculate_distance_km(originLat, originLng, destLat, destLng)
    dur = f"{max(1, int(dist / 35.0 * 60))} mins"
    return {"polyline": "", "distance": f"{dist} km", "duration": dur, "steps": []}
