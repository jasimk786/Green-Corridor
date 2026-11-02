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
            "distance_km": dist,
            "estimated_duration": dur,
            "isVerified": item.get("status") == "VERIFIED",
            "phone": item.get("phone") or item.get("contactNumber") or "108",
            "traumaLevel": item.get("traumaLevel") or "Emergency Care",
            "icuAvailable": item.get("icuAvailable", True),
        })

    result.sort(key=lambda x: x["distance"] if x["distance"] is not None else 999999)

    # Enrich with live OpenStreetMap/Nominatim hospitals in the surrounding region
    delta = 0.22  # ~24km bounding box around driver coordinates
    headers = {"User-Agent": "GreenCorridorEmergencyAmbulance/1.0 (info@greencorridor.org)"}
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(
                "https://nominatim.openstreetmap.org/search",
                params={
                    "q": "hospital",
                    "format": "json",
                    "limit": 50,
                    "viewbox": f"{longitude - delta},{latitude + delta},{longitude + delta},{latitude - delta}",
                    "bounded": 1,
                    "addressdetails": 1,
                },
                headers=headers,
            )
            if resp.status_code == 200:
                data = resp.json()
                for item in data:
                    try:
                        i_lat = float(item.get("lat"))
                        i_lng = float(item.get("lon"))
                        if i_lat == 0 and i_lng == 0:
                            continue
                        raw_name = item.get("name") or (item.get("display_name", "").split(",")[0])
                        raw_name = raw_name.strip()
                        clean = "".join(c for c in raw_name.lower() if c.isalnum())
                        if clean and not any(clean in s or s in clean for s in seen_names):
                            seen_names.add(clean)
                            d_km = calculate_distance_km(latitude, longitude, i_lat, i_lng)
                            result.append({
                                "id": f"osm-{item.get('place_id') or item.get('osm_id')}",
                                "name": raw_name,
                                "address": item.get("display_name", "Local Trauma & Healthcare Center"),
                                "latitude": i_lat,
                                "longitude": i_lng,
                                "distance": d_km,
                                "duration": f"{max(1, int(d_km / 40.0 * 60))} mins",
                                "isVerified": False,
                            })
                    except Exception:
                        pass
    except Exception as e:
        logger.warning(f"OpenStreetMap hospital discovery warning: {e}")

    result.sort(key=lambda x: x["distance"] if x["distance"] is not None else 999999)
    return result


@router.get("/route")
async def route(originLat: float, originLng: float, destLat: float, destLng: float):
    """Calculate actual road navigation route using OSRM with turn-by-turn steps."""
    # Try public OSRM engine for actual road geometry and navigation maneuvers
    url = f"https://router.project-osrm.org/route/v1/driving/{originLng},{originLat};{destLng},{destLat}?overview=full&geometries=geojson&steps=true"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url)
            if resp.status_code == 200:
                data = resp.json()
                if data.get("routes") and len(data["routes"]) > 0:
                    r = data["routes"][0]
                    dist_km = round(float(r.get("distance", 0)) / 1000.0, 2)
                    dur_min = round(float(r.get("duration", 0)) / 60.0, 1)
                    coords = [[lat, lng] for lng, lat in r.get("geometry", {}).get("coordinates", [])]
                    
                    # Extract turn-by-turn maneuvers
                    parsed_steps = []
                    for leg in r.get("legs", []):
                        for s in leg.get("steps", []):
                            m = s.get("maneuver", {})
                            loc = m.get("location", [0, 0])
                            m_type = m.get("type", "turn")
                            m_mod = m.get("modifier", "")
                            road_name = s.get("name") or "Main Road"
                            
                            # Build human-friendly navigation instruction
                            if m_type == "depart":
                                instruction = f"Depart on {road_name}"
                            elif m_type == "arrive":
                                instruction = f"Arrive at destination on {road_name}"
                            elif m_mod:
                                instruction = f"Turn {m_mod} onto {road_name}"
                            else:
                                instruction = f"Continue onto {road_name}"
                                
                            parsed_steps.append({
                                "instruction": instruction,
                                "type": m_type,
                                "modifier": m_mod,
                                "name": road_name,
                                "distanceMeters": round(float(s.get("distance", 0)), 1),
                                "durationSeconds": round(float(s.get("duration", 0)), 1),
                                "location": [loc[1], loc[0]],
                            })
                    
                    return {
                        "coordinates": coords,
                        "distanceKm": dist_km,
                        "durationMin": dur_min,
                        "distance": f"{dist_km} km",
                        "duration": f"{max(1, int(dur_min))} mins",
                        "engine": "OSRM Road Network",
                        "steps": parsed_steps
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
