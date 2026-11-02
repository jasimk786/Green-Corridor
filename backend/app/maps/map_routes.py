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
    """Return all nearby hospitals within proximity of the given location."""
    # Include all non-rejected hospitals in database
    docs = await db.hospitals.find({"status": {"$ne": "REJECTED"}}).to_list(length=300)
    result = []
    seen_names = set()

    for d in docs:
        item = doc_to_dict(d)
        h_lat = item.get("latitude")
        h_lng = item.get("longitude")
        dist = None
        dur = None
        if h_lat is not None and h_lng is not None:
            try:
                f_lat = float(h_lat)
                f_lng = float(h_lng)
                if not (f_lat == 0 and f_lng == 0):
                    dist = calculate_distance_km(latitude, longitude, f_lat, f_lng)
                    dur = f"{max(1, int(dist / 40.0 * 60))} mins"
            except (ValueError, TypeError):
                dist = None
        
        name = item.get("name", "Hospital").strip()
        seen_names.add(name.lower())
        result.append({
            "id": str(item.get("id") or item.get("_id")),
            "name": name,
            "address": item.get("address", "Registered Trauma Center"),
            "latitude": float(h_lat) if h_lat else latitude,
            "longitude": float(h_lng) if h_lng else longitude,
            "distance": dist,
            "duration": dur,
            "isVerified": item.get("status") == "VERIFIED",
        })

    result.sort(key=lambda x: x["distance"] if x["distance"] is not None else 999999)

    # If the nearest hospital is distant (>25km), also query live OpenStreetMap Overpass
    nearest_dist = result[0]["distance"] if result and result[0]["distance"] is not None else 999999
    if nearest_dist > 25.0:
        try:
            overpass_q = f"""[out:json][timeout:3];(
                node["amenity"="hospital"](around:25000,{latitude},{longitude});
                way["amenity"="hospital"](around:25000,{latitude},{longitude});
                node["healthcare"="hospital"](around:25000,{latitude},{longitude});
            );out center 40;"""
            async with httpx.AsyncClient(timeout=3.5) as client:
                resp = await client.post("https://overpass-api.de/api/interpreter", data={"data": overpass_q})
                if resp.status_code == 200:
                    data = resp.json()
                    for el in data.get("elements", []):
                        el_lat = el.get("lat") or el.get("center", {}).get("lat")
                        el_lon = el.get("lon") or el.get("center", {}).get("lon")
                        h_name = (el.get("tags", {}).get("name") or "").strip()
                        if el_lat and el_lon and h_name and h_name.lower() not in seen_names:
                            seen_names.add(h_name.lower())
                            d_km = calculate_distance_km(latitude, longitude, float(el_lat), float(el_lon))
                            result.append({
                                "id": f"osm-{el.get('id')}",
                                "name": h_name,
                                "address": el.get("tags", {}).get("addr:street") or el.get("tags", {}).get("addr:full") or "Local Healthcare Center",
                                "latitude": float(el_lat),
                                "longitude": float(el_lon),
                                "distance": d_km,
                                "duration": f"{max(1, int(d_km / 40.0 * 60))} mins",
                                "isVerified": False,
                            })
                    result.sort(key=lambda x: x["distance"] if x["distance"] is not None else 999999)
        except Exception as e:
            logger.warning(f"Overpass hospital discovery error: {e}")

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
