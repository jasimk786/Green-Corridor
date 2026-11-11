import os
import asyncio
from dotenv import load_dotenv
load_dotenv()
load_dotenv(os.path.join(os.path.dirname(__file__), '..', '..', '.env'))
import time
import base64
import logging
from typing import Optional, List, Dict, Any, Tuple
from fastapi import APIRouter, Response, Query, Request, HTTPException, status
from pydantic import BaseModel, Field
from datetime import datetime, timezone
from math import radians, sin, cos, sqrt, atan2
from app.database.mongodb import db
from app.utils.serializers import doc_to_dict
from app.realtime.event_broadcaster import broadcaster
import httpx

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/map")

# 1x1 transparent PNG fallback when TomTom key is unconfigured
TRANSPARENT_PNG_BYTES = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
)

# In-memory caches to protect rate limits and provide instant sub-second responses
_FLOW_TILE_CACHE: Dict[str, Tuple[float, bytes]] = {}
CACHE_TTL_FLOW_TILES = 60  # 60 seconds
_HOSPITAL_CACHE: Dict[str, Dict[str, Any]] = {}
_INCIDENTS_CACHE: Dict[str, Dict[str, Any]] = {}
CACHE_TTL_HOSPITALS = 600  # 10 minutes
CACHE_TTL_INCIDENTS = 60   # 60 seconds


def calculate_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371.0
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    c = 2 * atan2(sqrt(a), sqrt(1 - a))
    return round(R * c, 2)


from app.services.hospital_discovery_service import HospitalDiscoveryService

# ── DYNAMIC HOSPITAL DISCOVERY (OVERPASS API + NOMINATIM + LOCAL ENRICHMENT) ──

@router.get("/dynamic-hospitals")
@router.get("/nearby-hospitals")
async def get_dynamic_hospitals(
    response: Response,
    latitude: float = Query(..., description="Ambulance or search center latitude"),
    longitude: float = Query(..., description="Ambulance or search center longitude"),
    radiusKm: Optional[float] = Query(25.0, description="Search radius in kilometers"),
    minLat: Optional[float] = Query(None, description="Optional bounding box south latitude"),
    minLng: Optional[float] = Query(None, description="Optional bounding box west longitude"),
    maxLat: Optional[float] = Query(None, description="Optional bounding box north latitude"),
    maxLng: Optional[float] = Query(None, description="Optional bounding box east longitude"),
    search: Optional[str] = Query(None, description="Optional hospital name or address search"),
    hospitalType: Optional[str] = Query(None, description="Filter by hospital type: GOVT, PRIVATE, MULTI_SPECIALTY, CLINIC, HOSPITAL"),
    offset: int = Query(0, ge=0, description="Pagination offset"),
    limit: int = Query(500, ge=1, le=1500, description="Maximum hospitals to return"),
    forceRefresh: bool = Query(False, description="Force refresh from OpenStreetMap Overpass API"),
):
    """
    Dynamically discover all nearby hospitals from OpenStreetMap (Overpass API)
    and registered facilities based on the ambulance's live GPS coordinates or map viewport.
    Retrieves all valid hospitals (General, Multi-Speciality, Government, Private, Clinics, Doctors)
    with accurate node/way/relation coordinates without arbitrary 25-hospital limits.
    """
    bbox = None
    if minLat is not None and minLng is not None and maxLat is not None and maxLng is not None:
        bbox = (float(minLat), float(minLng), float(maxLat), float(maxLng))

    hospitals, total_count = await HospitalDiscoveryService.get_all_hospitals(
        latitude=latitude,
        longitude=longitude,
        radius_km=float(radiusKm or 25.0),
        bbox=bbox,
        search=search,
        hospital_type=hospitalType,
        limit=limit,
        offset=offset,
        force_refresh=forceRefresh,
    )

    response.headers["X-Total-Count"] = str(total_count)
    response.headers["X-Result-Count"] = str(len(hospitals))
    response.headers["Access-Control-Expose-Headers"] = "X-Total-Count, X-Result-Count"

    return hospitals


# ── GENUINE TOMTOM LIVE TRAFFIC INTEGRATION (FLOW TILE & INCIDENTS PROXY) ──

@router.get("/traffic/status")
async def get_traffic_status():
    """Check configuration and availability of TomTom Live Traffic services."""
    api_key = (os.getenv("TOMTOM_API_KEY") or "").strip()
    has_key = bool(api_key and len(api_key) > 8 and api_key != "your_tomtom_api_key_here")
    return {
        "status": "CONFIGURED" if has_key else "UNCONFIGURED",
        "provider": "TomTom Live Traffic",
        "hasApiKey": has_key,
        "message": (
            "TomTom Live Traffic Flow & Incidents active"
            if has_key
            else "TomTom API key not configured in TOMTOM_API_KEY. Add key in backend/.env to view real-time traffic."
        ),
        "lastChecked": time.time(),
    }


@router.get("/traffic/flow-tile/{z}/{x}/{y}.png")
async def get_traffic_flow_tile(z: int, x: int, y: int):
    """
    Proxy live TomTom Traffic Flow raster tiles directly to MapLibre GL JS.
    Renders actual road congestion geometry (Green, Yellow, Orange, Red)
    without exposing the TomTom API key in the browser.
    """
    tile_key = f"{z}/{x}/{y}"
    now = time.time()
    if tile_key in _FLOW_TILE_CACHE:
        cached_time, cached_bytes = _FLOW_TILE_CACHE[tile_key]
        if now - cached_time < CACHE_TTL_FLOW_TILES:
            return Response(content=cached_bytes, media_type="image/png", headers={"Cache-Control": "public, max-age=60"})

    api_key = (os.getenv("TOMTOM_API_KEY") or "").strip()
    if not api_key or api_key == "your_tomtom_api_key_here":
        return Response(content=TRANSPARENT_PNG_BYTES, media_type="image/png")

    tomtom_tile_url = f"https://api.tomtom.com/traffic/map/4/tile/flow/relative/{z}/{x}/{y}.png?key={api_key}&thickness=10"
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(tomtom_tile_url)
            if resp.status_code == 200:
                _FLOW_TILE_CACHE[tile_key] = (now, resp.content)
                return Response(
                    content=resp.content,
                    media_type="image/png",
                    headers={"Cache-Control": "public, max-age=60"}
                )
            logger.warning(f"TomTom flow tile status {resp.status_code} for {z}/{x}/{y}")
    except Exception as e:
        logger.debug(f"TomTom flow tile error: {e}")

    return Response(content=TRANSPARENT_PNG_BYTES, media_type="image/png")


async def _fetch_manual_road_incidents(minLat: float, minLng: float, maxLat: float, maxLng: float) -> List[Dict[str, Any]]:
    """Fetch active TMC/driver-reported road blockages and accidents inside bounding box."""
    items: List[Dict[str, Any]] = []
    try:
        manual_docs = await db.road_incidents.find({
            "status": "ACTIVE",
            "latitude": {"$gte": minLat, "$lte": maxLat},
            "longitude": {"$gte": minLng, "$lte": maxLng},
        }).sort("createdAt", -1).limit(50).to_list(length=50)
        for m in manual_docs:
            items.append({
                "id": str(m.get("incidentId") or m.get("_id")),
                "type": m.get("type", "Road Blockage"),
                "iconCategory": 8 if "block" in str(m.get("type", "")).lower() or "closed" in str(m.get("type", "")).lower() else 1,
                "description": m.get("description") or "Reported road blockage",
                "severity": m.get("severity", "Severe / Blocking"),
                "coordinates": [float(m["latitude"]), float(m["longitude"])],
                "lineCoordinates": None,
                "fromRoad": m.get("roadName") or "Reported Location",
                "toRoad": m.get("area") or "Corridor Segment",
                "source": "TMC_REPORTED",
                "reportedBy": m.get("reportedByName") or m.get("reportedByRole"),
                "startTime": m.get("createdAt").isoformat() if isinstance(m.get("createdAt"), datetime) else str(m.get("createdAt") or ""),
            })
    except Exception as m_err:
        logger.debug("Manual road incidents fetch skipped: %s", m_err)
    return items


@router.get("/traffic/incidents")
async def get_traffic_incidents(
    minLat: float = Query(..., description="South bounding latitude"),
    minLng: float = Query(..., description="West bounding longitude"),
    maxLat: float = Query(..., description="North bounding latitude"),
    maxLng: float = Query(..., description="East bounding longitude"),
):
    """
    Retrieve live TomTom Traffic Incidents (Accidents, Road closures, Construction, Jams)
    plus manually reported TMC/driver road blockages within the current viewport.
    """
    api_key = (os.getenv("TOMTOM_API_KEY") or "").strip()
    if not api_key or api_key == "your_tomtom_api_key_here":
        manual_items = await _fetch_manual_road_incidents(minLat, minLng, maxLat, maxLng)
        return {
            "configured": False,
            "provider": "TomTom",
            "count": len(manual_items),
            "incidents": manual_items,
            "message": "TomTom API key not configured in TOMTOM_API_KEY",
            "lastUpdated": time.time(),
        }

    cache_key = f"{round(minLat, 3)}:{round(minLng, 3)}:{round(maxLat, 3)}:{round(maxLng, 3)}"
    now = time.time()
    if cache_key in _INCIDENTS_CACHE and (now - _INCIDENTS_CACHE[cache_key]["time"]) < CACHE_TTL_INCIDENTS:
        return _INCIDENTS_CACHE[cache_key]["data"]

    url = (
        f"https://api.tomtom.com/traffic/services/5/incidentDetails"
        f"?bbox={minLng},{minLat},{maxLng},{maxLat}"
        f"&fields={{incidents{{type,geometry{{type,coordinates}},properties{{iconCategory,magnitudeOfDelay,events{{description,code}},startTime,endTime,from,to,length}}}}}}"
        f"&language=en-GB&categoryFilter=0,1,2,3,4,5,6,7,8,9,10,11,14&key={api_key}"
    )

    category_map = {
        0: "Unknown Incident",
        1: "Accident",
        2: "Fog",
        3: "Dangerous Conditions",
        4: "Rain",
        5: "Ice",
        6: "Traffic Jam",
        7: "Lane Closed",
        8: "Road Closed",
        9: "Road Construction",
        10: "High Winds",
        11: "Flooding",
        14: "Broken Down Vehicle",
    }
    delay_magnitude_map = {
        0: "Unknown",
        1: "Minor",
        2: "Moderate",
        3: "Major",
        4: "Severe / Blocking",
    }

    incidents: List[Dict[str, Any]] = []
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(url)
            if resp.status_code == 200:
                data = resp.json()
                raw_incidents = data.get("incidents", [])
                for idx, inc in enumerate(raw_incidents):
                    geom = inc.get("geometry", {})
                    props = inc.get("properties", {})
                    coords = geom.get("coordinates", [])
                    # Coordinates format: [lon, lat] or [[lon, lat], ...]
                    point_coord = None
                    if geom.get("type") == "Point" and len(coords) == 2:
                        point_coord = [coords[1], coords[0]]
                    elif geom.get("type") == "LineString" and len(coords) > 0:
                        mid = coords[len(coords) // 2]
                        point_coord = [mid[1], mid[0]]

                    if not point_coord:
                        continue

                    icon_cat = props.get("iconCategory", 0)
                    events = props.get("events", [])
                    desc = events[0].get("description") if events else None
                    if not desc:
                        desc = f"{category_map.get(icon_cat, 'Traffic Incident')} reported on road"

                    incidents.append({
                        "id": f"tomtom-inc-{idx}",
                        "type": category_map.get(icon_cat, "Incident"),
                        "iconCategory": icon_cat,
                        "description": desc,
                        "severity": delay_magnitude_map.get(props.get("magnitudeOfDelay", 0), "Moderate"),
                        "coordinates": point_coord,
                        "lineCoordinates": [[c[1], c[0]] for c in coords] if geom.get("type") == "LineString" else None,
                        "fromRoad": props.get("from", "Current Road"),
                        "toRoad": props.get("to", "Intersection"),
                        "startTime": props.get("startTime"),
                        "endTime": props.get("endTime"),
                        "lengthMeters": props.get("length", 0),
                    })
    except Exception as e:
        logger.warning(f"TomTom incidents API error: {e}")

    # Include active manually-reported road blockages/accidents within viewport
    incidents.extend(await _fetch_manual_road_incidents(minLat, minLng, maxLat, maxLng))

    result = {
        "configured": True,
        "provider": "TomTom Live Traffic",
        "count": len(incidents),
        "incidents": incidents,
        "lastUpdated": now,
    }
    _INCIDENTS_CACHE[cache_key] = {"time": now, "data": result}
    return result


class RoadIncidentCreate(BaseModel):
    type: str = Field("Road Blockage", description="Road Blockage, Accident, Road Construction, Flooding, Lane Closed")
    severity: str = Field("Severe / Blocking", description="Minor, Moderate, Major, Severe / Blocking")
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    roadName: Optional[str] = Field(None, max_length=200)
    area: Optional[str] = Field(None, max_length=200)
    description: str = Field(..., min_length=3, max_length=500)


@router.get("/road-incidents")
async def list_road_incidents(request: Request, status_filter: str = Query("ACTIVE", alias="status")):
    """List reported road blockages and accidents."""
    query: Dict[str, Any] = {}
    if status_filter and status_filter.upper() != "ALL":
        query["status"] = status_filter.upper()
    docs = await db.road_incidents.find(query).sort("createdAt", -1).limit(100).to_list(length=100)
    return [doc_to_dict(d) for d in docs]


@router.post("/road-incidents")
async def report_road_incident(payload: RoadIncidentCreate, request: Request):
    """Allow TMC, Admin, or Driver to report a live road blockage or accident."""
    if not getattr(request.state, "user_id", None):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    role = str(getattr(request.state, "role", "tmc"))
    user_id = str(getattr(request.state, "user_id", ""))
    user_name = getattr(request.state, "name", None) or getattr(request.state, "username", None) or role.upper()

    now = datetime.now(timezone.utc)
    incident_id = f"ROAD-{int(now.timestamp())}-{str(user_id)[-4:].upper()}"
    doc = {
        "incidentId": incident_id,
        "type": payload.type.strip(),
        "severity": payload.severity.strip(),
        "latitude": float(payload.latitude),
        "longitude": float(payload.longitude),
        "roadName": (payload.roadName or "").strip() or "Reported Roadway",
        "area": (payload.area or "").strip() or "Mysuru Corridor",
        "description": payload.description.strip(),
        "status": "ACTIVE",
        "reportedBy": user_id,
        "reportedByRole": role,
        "reportedByName": user_name,
        "createdAt": now,
        "updatedAt": now,
    }
    await db.road_incidents.insert_one(doc)
    _INCIDENTS_CACHE.clear()

    await db.audit_logs.insert_one({
        "module": "RoadIncident",
        "action": "REPORT_ROAD_BLOCKAGE",
        "incidentId": incident_id,
        "type": doc["type"],
        "severity": doc["severity"],
        "roadName": doc["roadName"],
        "performedBy": user_id,
        "role": role,
        "timestamp": now,
    })

    event_data = {
        "incidentId": incident_id,
        "type": doc["type"],
        "severity": doc["severity"],
        "latitude": doc["latitude"],
        "longitude": doc["longitude"],
        "roadName": doc["roadName"],
        "description": doc["description"],
        "reportedBy": user_name,
        "timestamp": now.isoformat(),
    }
    try:
        await broadcaster.broadcast("road:incident_reported", event_data)
    except Exception:
        pass

    return {"status": "REPORTED", "incident": doc_to_dict(doc)}


@router.patch("/road-incidents/{incident_id}/resolve")
async def resolve_road_incident(incident_id: str, request: Request):
    """Clear an active road blockage/accident (TMC/Admin only)."""
    if not getattr(request.state, "user_id", None):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    role = str(getattr(request.state, "role", "")).lower()
    if role not in {"admin", "tmc", "tmc-operator", "tmc-supervisor", "tmc_operator", "tmc_supervisor"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="TMC or Admin role required to clear road incidents")

    from bson import ObjectId
    query: Dict[str, Any] = {"incidentId": incident_id}
    if ObjectId.is_valid(incident_id):
        query = {"$or": [{"incidentId": incident_id}, {"_id": ObjectId(incident_id)}]}

    now = datetime.now(timezone.utc)
    res = await db.road_incidents.update_one(query, {"$set": {"status": "RESOLVED", "resolvedAt": now, "updatedAt": now}})
    if res.matched_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Road incident not found")
    _INCIDENTS_CACHE.clear()

    try:
        await broadcaster.broadcast("road:incident_resolved", {"incidentId": incident_id, "resolvedAt": now.isoformat()})
    except Exception:
        pass

    return {"status": "RESOLVED", "incidentId": incident_id}


@router.get("/my-location")
async def get_my_location(request: Request = None):
    """
    Resolve client's real-time geographical coordinates via IP network geolocation fallback.
    Used when browser HTML5 GPS permission is denied or satellite fix is unavailable on desktop.
    """
    try:
        async with httpx.AsyncClient(timeout=3.5) as client:
            resp = await client.get("http://ip-api.com/json")
            if resp.status_code == 200:
                data = resp.json()
                if data.get("status") == "success" and "lat" in data and "lon" in data:
                    return {
                        "latitude": float(data["lat"]),
                        "longitude": float(data["lon"]),
                        "city": data.get("city", "Local City"),
                        "region": data.get("regionName", ""),
                        "country": data.get("country", ""),
                        "source": "IP_NETWORK_GEOLOCATION",
                    }
    except Exception as e:
        logger.warning(f"IP geolocation error: {e}")

    return {
        "latitude": 12.2958,
        "longitude": 76.6394,
        "city": "Mysuru",
        "region": "Karnataka",
        "country": "India",
        "source": "FALLBACK_DEFAULT",
    }


# ── MULTI-ENGINE INTELLIGENT SHORTEST ROAD ROUTING SERVICE ──

async def fetch_osrm_routes(originLat: float, originLng: float, destLat: float, destLng: float) -> list:
    """Fetch high-precision OpenStreetMap road network route(s) via OSRM."""
    osrm_url = (
        f"https://router.project-osrm.org/route/v1/driving/"
        f"{originLng},{originLat};{destLng},{destLat}"
        f"?overview=full&geometries=geojson&steps=true&alternatives=true"
    )
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(osrm_url)
            if resp.status_code == 200:
                data = resp.json()
                routes = data.get("routes", [])
                parsed_routes = []
                for r in routes:
                    dist_km = round(float(r.get("distance", 0)) / 1000.0, 2)
                    dur_min = round(float(r.get("duration", 0)) / 60.0, 1)
                    coords = [[lat, lng] for lng, lat in r.get("geometry", {}).get("coordinates", [])]
                    parsed_steps = []
                    for leg in r.get("legs", []):
                        for s in leg.get("steps", []):
                            m = s.get("maneuver", {})
                            loc = m.get("location", [0, 0])
                            m_type = m.get("type", "turn")
                            m_mod = m.get("modifier", "")
                            road_name = s.get("name") or "Road"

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

                    parsed_routes.append({
                        "coordinates": coords,
                        "distanceKm": dist_km,
                        "durationMin": dur_min,
                        "distance": f"{dist_km} km",
                        "duration": f"{max(1, int(dur_min))} mins",
                        "engine": "OSRM Road Network",
                        "label": "Nearest road path",
                        "steps": parsed_steps,
                    })
                return parsed_routes
    except Exception as e:
        logger.warning(f"OSRM routing failed: {e}")
    return []


async def fetch_tomtom_routes(originLat: float, originLng: float, destLat: float, destLng: float, api_key: str) -> list:
    """Fetch live traffic-aware commercial road route(s) via TomTom."""
    if not api_key or len(api_key) < 8 or api_key == "your_tomtom_api_key_here":
        return []
    try:
        tomtom_url = (
            f"https://api.tomtom.com/routing/1/calculateRoute/"
            f"{originLat},{originLng}:{destLat},{destLng}/json"
            f"?key={api_key}&traffic=true&instructionsType=text&maxAlternatives=2"
        )
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(tomtom_url)
            if resp.status_code == 200:
                data = resp.json()
                routes = data.get("routes", [])
                parsed_routes = []
                for r in routes:
                    summary = r.get("summary", {})
                    dist_km = round(float(summary.get("lengthInMeters", 0)) / 1000.0, 2)
                    dur_min = round(float(summary.get("travelTimeInSeconds", 0)) / 60.0, 1)
                    traffic_delay_sec = int(summary.get("trafficDelayInSeconds", 0))

                    coords = []
                    for leg in r.get("legs", []):
                        for pt in leg.get("points", []):
                            coords.append([float(pt["latitude"]), float(pt["longitude"])])

                    parsed_steps = []
                    instructions = r.get("guidance", {}).get("instructions", [])
                    for inst in instructions:
                        raw_type = str(inst.get("maneuver", "turn") or "turn").upper()
                        raw_angle = inst.get("turnAngleInDecimalDegrees")
                        try:
                            angle_deg = float(raw_angle) if raw_angle is not None and str(raw_angle) != "" else 0.0
                        except (TypeError, ValueError):
                            angle_deg = 0.0

                        norm_type = "turn"
                        norm_mod = "straight"
                        if "ARRIVE" in raw_type:
                            norm_type = "arrive"
                            norm_mod = ""
                        elif "DEPART" in raw_type:
                            norm_type = "depart"
                            norm_mod = "straight"
                        elif "UTURN" in raw_type or abs(angle_deg) >= 150:
                            norm_type = "uturn"
                            norm_mod = "uturn"
                        elif "RIGHT" in raw_type or angle_deg > 20:
                            norm_mod = "right"
                        elif "LEFT" in raw_type or angle_deg < -20:
                            norm_mod = "left"

                        parsed_steps.append({
                            "instruction": inst.get("message", "Continue on road"),
                            "type": norm_type,
                            "modifier": norm_mod,
                            "name": inst.get("street", "Road"),
                            "distanceMeters": round(float(inst.get("routeOffsetInMeters", 0)), 1),
                            "durationSeconds": round(float(inst.get("travelTimeInSeconds", 0)), 1),
                            "location": [
                                inst.get("point", {}).get("latitude", originLat),
                                inst.get("point", {}).get("longitude", originLng),
                            ],
                        })

                    parsed_routes.append({
                        "coordinates": coords,
                        "distanceKm": dist_km,
                        "durationMin": dur_min,
                        "trafficDelaySeconds": traffic_delay_sec,
                        "distance": f"{dist_km} km",
                        "duration": f"{max(1, int(dur_min))} mins",
                        "engine": "TomTom Live Traffic-Aware",
                        "label": "Traffic corridor",
                        "steps": parsed_steps,
                    })
                return parsed_routes
    except Exception as e:
        logger.warning(f"TomTom routing failed: {e}")
    return []


@router.get("/route")
async def route(originLat: float, originLng: float, destLat: float, destLng: float):
    """
    Calculate the optimal road navigation route.
    Concurrently queries both OpenStreetMap (OSRM) and TomTom Traffic to guarantee
    the absolute NEAREST / SHORTEST path for emergency navigation without detours.
    """
    api_key = (os.getenv("TOMTOM_API_KEY") or "").strip()

    # 1. Concurrently query both engines for candidates
    osrm_task = fetch_osrm_routes(originLat, originLng, destLat, destLng)
    tomtom_task = fetch_tomtom_routes(originLat, originLng, destLat, destLng, api_key)
    results = await asyncio.gather(osrm_task, tomtom_task, return_exceptions=True)

    all_routes = []
    if isinstance(results[0], list):
        all_routes.extend(results[0])
    if isinstance(results[1], list):
        all_routes.extend(results[1])

    if all_routes:
        # 2. Sort strictly by SHORTEST physical road distance (Nearest Path first!)
        all_routes.sort(key=lambda r: (r.get("distanceKm", 999.0), r.get("durationMin", 999.0)))

        primary = dict(all_routes[0])
        primary["label"] = f"Nearest path ({primary['distanceKm']} km)"

        # Collect distinct alternatives (difference in distance > 80 meters or distinct path)
        distinct_alternatives = []
        for alt in all_routes[1:]:
            dist_diff = abs(alt.get("distanceKm", 0) - primary.get("distanceKm", 0))
            if dist_diff >= 0.08:
                alt_copy = dict(alt)
                alt_copy["label"] = f"Alternative via {alt_copy.get('engine', 'Road')} ({alt_copy['distanceKm']} km)"
                distinct_alternatives.append(alt_copy)

        primary["alternatives"] = distinct_alternatives[:2]
        return primary

    # 3. Direct Trajectory Fallback if both online routers are unreachable
    dist = calculate_distance_km(originLat, originLng, destLat, destLng)
    dur = f"{max(1, int(dist / 35.0 * 60))} mins"
    return {
        "coordinates": [[originLat, originLng], [destLat, destLng]],
        "distanceKm": dist,
        "durationMin": max(1.0, round((dist / 35.0) * 60, 1)),
        "distance": f"{dist} km",
        "duration": dur,
        "engine": "Direct Trajectory",
        "label": "Direct trajectory",
        "steps": [],
        "alternatives": [],
    }
