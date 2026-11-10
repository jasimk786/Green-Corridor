import os
from fastapi import APIRouter, Request, HTTPException, status
import httpx
from typing import List, Dict, Any
from app.database.mongodb import db
from app.utils.geo import nearest_distance_to_route

router = APIRouter(prefix="/api/route", tags=["Route & Junction"])

OSRM_BASE_URL = os.getenv("OSRM_BASE_URL", "https://router.project-osrm.org").rstrip("/")

# Helper: fetch OSRM route
async def fetch_osrm_route(start: str, end: str) -> Dict[str, Any]:
    """Call the OSRM HTTP API and return the JSON response.
    * start, end – "lon,lat" strings.
    """
    url = f"{OSRM_BASE_URL}/route/v1/driving/{start};{end}?overview=full&geometries=geojson"
    async with httpx.AsyncClient() as client:
        resp = await client.get(url, timeout=10.0)
        if resp.status_code != 200:
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY,
                                detail="OSRM service unavailable or request failed")
        data = resp.json()
        if not data.get("routes"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                detail="No route found for given coordinates")
        return data

@router.get("/calculate", summary="Calculate route and locate junctions")
async def calculate_route(
    request: Request,
    start_lat: float,
    start_lng: float,
    end_lat: float,
    end_lng: float,
    include_inactive: bool = False,
):
    """Return OSRM route geometry plus ordered list of junctions that lie within
    the activation radius of the route.
    * ``include_inactive`` – if ``True`` also returns junctions marked ``active=False``.
    """
    start = f"{start_lng},{start_lat}"
    end = f"{end_lng},{end_lat}"
    route_data = await fetch_osrm_route(start, end)
    route = route_data["routes"][0]
    geometry = route["geometry"]["coordinates"]
    route_coords = [(lat, lng) for lng, lat in geometry]

    query = {}
    if not include_inactive:
        query["active"] = True
    junction_docs = await db.junctions.find(query).to_list(length=500)

    nearby: List[Dict[str, Any]] = []
    for doc in junction_docs:
        # Determine centre point of junction (average of approaches if needed)
        if "location" in doc and doc["location"].get("latitude") is not None:
            junction_point = (doc["location"]["latitude"], doc["location"]["longitude"])
        else:
            lat_sum = lon_sum = cnt = 0
            for app in doc.get("approaches", {}).values():
                if app.get("latitude") is None:
                    continue
                lat_sum += app["latitude"]
                lon_sum += app["longitude"]
                cnt += 1
            if cnt == 0:
                continue
            junction_point = (lat_sum / cnt, lon_sum / cnt)
        dist_km = nearest_distance_to_route(junction_point, route_coords)
        radius_km = doc.get("activation_radius_m", 0) / 1000.0
        if dist_km <= radius_km:
            best_dir = None
            best_dir_dist = float("inf")
            for direction, approach in doc.get("approaches", {}).items():
                a_lat = approach.get("latitude")
                a_lng = approach.get("longitude")
                if a_lat is None:
                    continue
                d = nearest_distance_to_route((a_lat, a_lng), route_coords)
                if d < best_dir_dist:
                    best_dir_dist = d
                    best_dir = direction
            nearby.append({
                "junction_id": doc.get("junction_id"),
                "name": doc.get("name"),
                "approach": best_dir,
                "distance_km": round(dist_km, 3),
                "activation_radius_m": doc.get("activation_radius_m"),
            })
    nearby.sort(key=lambda x: x["distance_km"])
    return {
        "route": {
            "distance_km": route.get("distance", 0) / 1000.0,
            "duration_min": route.get("duration", 0) / 60.0,
            "geometry": geometry,
        },
        "nearby_junctions": nearby,
    }
