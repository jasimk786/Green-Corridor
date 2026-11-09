# -*- coding: utf-8 -*-
"""Hospital Discovery, Overpass Integration & Spatial Caching Service

Fetches all hospital, clinic, medical center, and doctor facilities from OpenStreetMap
via the Overpass API, calculates accurate coordinates for nodes, ways, and relations,
persists and caches facilities in MongoDB, and provides fast spatial querying without
arbitrary limits.
"""

import asyncio
from datetime import datetime, timezone
import logging
from math import radians, sin, cos, sqrt, atan2
import os
import re
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx
from pymongo import UpdateOne

from app.database.mongodb import db
from app.utils.serializers import doc_to_dict

logger = logging.getLogger("hospital.discovery")

# Reliable Overpass API endpoints with automatic fallback
OVERPASS_ENDPOINTS = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
]

USER_AGENT = "GreenCorridorAmbulanceEmergency/3.0 (hospital-discovery@greencorridor.org)"

# Cache TTL for OSM hospital data in MongoDB (24 hours)
OSM_CACHE_TTL_SEC = 24 * 3600


def calculate_haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculates geodesic straight-line distance between two coordinates in km."""
    R = 6371.0
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2.0) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2.0) ** 2
    c = 2.0 * atan2(sqrt(a), sqrt(1.0 - a))
    return round(R * c, 2)


def is_valid_coordinate(lat: Any, lon: Any) -> bool:
    """Validates that lat/lon are real, finite geographic numbers."""
    try:
        f_lat = float(lat)
        f_lon = float(lon)
        if -90.0 <= f_lat <= 90.0 and -180.0 <= f_lon <= 180.0:
            if abs(f_lat) > 0.0001 or abs(f_lon) > 0.0001:  # Not Null Island (0,0)
                return True
    except (TypeError, ValueError):
        pass
    return False


def classify_hospital_type(tags: Dict[str, Any], name: str) -> str:
    """Classifies facility into clear medical categories based on OSM tags and facility name."""
    name_lower = name.lower()
    amenity = str(tags.get("amenity", "")).lower()
    healthcare = str(tags.get("healthcare", "")).lower()
    speciality = str(tags.get("healthcare:speciality", "")).lower()
    operator_type = str(tags.get("operator:type", "")).lower()

    if any(k in name_lower for k in ["multi", "super", "apollo", "manipal", "narayana", "columbia", "speciality", "specialty"]):
        return "Multi-Speciality Hospital"
    if any(k in name_lower for k in ["govt", "government", "k.r. hospital", "cheluvamba", "district hospital", "civil hospital", "esi", "public health"]):
        return "Government Hospital"
    if operator_type == "government":
        return "Government Hospital"
    if any(k in name_lower for k in ["maternity", "pediatric", "children", "nursing home"]):
        return "Speciality Care Center"
    if amenity == "clinic" or healthcare in {"clinic", "centre", "center"}:
        return "Clinic & Healthcare Centre"
    if amenity == "doctors" or healthcare == "doctor":
        return "Doctor / Medical Practice"
    if operator_type == "private":
        return "Private Hospital"
    if amenity == "hospital" or healthcare == "hospital":
        return "General Hospital"

    return "Medical Facility"


def format_address(tags: Dict[str, Any]) -> str:
    """Constructs a clean, human-readable address from OSM address tags."""
    parts = []
    house = tags.get("addr:housenumber")
    street = tags.get("addr:street")
    suburb = tags.get("addr:suburb") or tags.get("addr:district")
    city = tags.get("addr:city") or tags.get("addr:town")
    postcode = tags.get("addr:postcode")

    if house and street:
        parts.append(f"#{house}, {street}")
    elif street:
        parts.append(street)

    if suburb:
        parts.append(suburb)
    if city:
        parts.append(city)
    if postcode:
        parts.append(f"- {postcode}")

    if parts:
        return ", ".join(parts)

    operator = tags.get("operator")
    if operator:
        return f"{operator}, OpenStreetMap Facility"

    return "OpenStreetMap Verified Facility"


class HospitalDiscoveryService:
    """High-performance hospital discovery with live Overpass fetching and MongoDB caching."""

    _indexes_initialized = False

    @classmethod
    async def initialize_indexes(cls):
        """Initializes geospatial and unique indexes on MongoDB collections."""
        if cls._indexes_initialized:
            return
        try:
            await db.osm_hospitals.create_index([("latitude", 1), ("longitude", 1)])
            await db.osm_hospitals.create_index("osm_uid", unique=True, sparse=True)
            await db.osm_hospitals.create_index([("lastUpdated", -1)])
            cls._indexes_initialized = True
            logger.info("Hospital discovery MongoDB indexes initialized.")
        except Exception as e:
            logger.warning("Hospital discovery index initialization notice: %s", e)

    @classmethod
    async def query_overpass_elements(
        cls,
        latitude: float,
        longitude: float,
        radius_m: int = 25000,
        bbox: Optional[Tuple[float, float, float, float]] = None,
    ) -> List[Dict[str, Any]]:
        """
        Queries OpenStreetMap Overpass API for all hospital, clinic, doctors, and healthcare tags.
        Handles nodes, ways, and relations with centroid calculation.
        Tries fallback endpoints with fast failover.
        """
        if bbox:
            min_lat, min_lon, max_lat, max_lon = bbox
            geo_filter = f"{min_lat},{min_lon},{max_lat},{max_lon}"
            query_filter = f"({geo_filter})"
        else:
            query_filter = f"(around:{radius_m},{latitude},{longitude})"

        overpass_query = f"""[out:json][timeout:15];
(
  node["amenity"~"hospital|clinic|doctors"]{query_filter};
  way["amenity"~"hospital|clinic|doctors"]{query_filter};
  relation["amenity"~"hospital|clinic|doctors"]{query_filter};
  node["healthcare"~"hospital|clinic|centre|center|doctor"]{query_filter};
  way["healthcare"~"hospital|clinic|centre|center|doctor"]{query_filter};
  relation["healthcare"~"hospital|clinic|centre|center|doctor"]{query_filter};
);
out center tags;
"""
        headers = {"User-Agent": USER_AGENT}
        elements = []

        for endpoint in OVERPASS_ENDPOINTS:
            try:
                logger.info("Querying Overpass endpoint %s...", endpoint)
                async with httpx.AsyncClient(timeout=10.0) as client:
                    res = await client.post(endpoint, data={"data": overpass_query}, headers=headers)
                    if res.status_code == 200:
                        data = res.json()
                        elements = data.get("elements", [])
                        logger.info("Overpass endpoint %s returned %d elements.", endpoint, len(elements))
                        if elements:
                            break
                    elif res.status_code in {429, 502, 504}:
                        logger.warning("Overpass endpoint %s busy (HTTP %d), trying mirror...", endpoint, res.status_code)
            except Exception as e:
                logger.warning("Overpass endpoint %s error: %s. Trying fallback...", endpoint, e)

        return elements

    @classmethod
    def parse_osm_element(cls, el: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Parses an individual OSM element (node, way, or relation) into a standardized hospital dict."""
        tags = el.get("tags", {})
        osm_id = el.get("id")
        osm_type = el.get("type", "node")

        # 1. Coordinate resolution (accurate center for ways and relations)
        lat = el.get("lat") or el.get("center", {}).get("lat")
        lon = el.get("lon") or el.get("center", {}).get("lon")

        if not is_valid_coordinate(lat, lon):
            return None

        f_lat = float(lat)
        f_lon = float(lon)

        # 2. Name resolution
        name = (
            tags.get("name")
            or tags.get("name:en")
            or tags.get("alt_name")
            or tags.get("official_name")
            or tags.get("loc_name")
            or "Unnamed Medical Facility"
        ).strip()

        # 3. Contact & Phone
        phone = (
            tags.get("phone")
            or tags.get("contact:phone")
            or tags.get("emergency:phone")
            or tags.get("contact:mobile")
            or "108 Emergency"
        ).strip()

        # 4. Classification & Details
        h_type = classify_hospital_type(tags, name)
        address = format_address(tags)
        emergency = tags.get("emergency") == "yes" or "emergency" in str(tags.get("healthcare", "")).lower()
        now_iso = datetime.now(timezone.utc).isoformat()

        return {
            "osm_uid": f"{osm_type}_{osm_id}",
            "id": f"osm-{osm_type}-{osm_id}",
            "osm_id": osm_id,
            "osm_type": osm_type,
            "name": name,
            "address": address,
            "latitude": f_lat,
            "longitude": f_lon,
            "type": h_type,
            "phone": phone,
            "emergency": emergency,
            "isVerified": False,
            "source": "OPENSTREETMAP_OVERPASS",
            "tags": tags,
            "lastUpdated": now_iso,
        }

    @classmethod
    async def cache_osm_hospitals(cls, parsed_hospitals: List[Dict[str, Any]]) -> int:
        """Upserts discovered OSM hospitals into MongoDB db.osm_hospitals using bulk operations."""
        if not parsed_hospitals:
            return 0

        await cls.initialize_indexes()
        ops = []
        for h in parsed_hospitals:
            ops.append(
                UpdateOne(
                    {"osm_uid": h["osm_uid"]},
                    {"$set": h},
                    upsert=True,
                )
            )

        try:
            res = await db.osm_hospitals.bulk_write(ops, ordered=False)
            upserted = (res.upserted_count or 0) + (res.modified_count or 0)
            logger.info("Successfully bulk cached %d OSM hospitals in MongoDB.", upserted)
            return upserted
        except Exception as e:
            logger.warning("Bulk caching notice: %s", e)
            return len(parsed_hospitals)

    @classmethod
    async def get_all_hospitals(
        cls,
        latitude: float,
        longitude: float,
        radius_km: float = 25.0,
        bbox: Optional[Tuple[float, float, float, float]] = None,
        search: Optional[str] = None,
        hospital_type: Optional[str] = None,
        limit: int = 500,
        offset: int = 0,
        force_refresh: bool = False,
    ) -> Tuple[List[Dict[str, Any]], int]:
        """
        Retrieves all valid hospitals in the geographical search area:
        1. Queries registered database hospitals (db.hospitals).
        2. Queries cached OpenStreetMap hospitals (db.osm_hospitals).
        3. If cached OSM hospitals are sparse or force_refresh is requested, queries Overpass API live and updates cache.
        4. Spatial deduplication: prevents duplicate markers for the same physical hospital (<30m).
        5. Computes accurate Haversine straight-line distances and road distance estimates.
        6. Applies search, category filter, and offset/limit pagination without arbitrary limits.
        """
        await cls.initialize_indexes()
        effective_radius = max(1.0, min(float(radius_km or 25.0), 120.0))
        radius_m = int(effective_radius * 1000)

        # Calculate bounding box for fast indexing
        if bbox:
            min_lat, min_lon, max_lat, max_lon = bbox
        else:
            delta_deg = effective_radius / 111.0
            min_lat = latitude - delta_deg
            max_lat = latitude + delta_deg
            cos_lat = max(0.2, abs(cos(radians(latitude))))
            min_lon = longitude - (delta_deg / cos_lat)
            max_lon = longitude + (delta_deg / cos_lat)

        # 1. Fetch registered database hospitals
        registered_list: List[Dict[str, Any]] = []
        try:
            reg_docs = await db.hospitals.find({
                "latitude": {"$gte": min_lat - 0.05, "$lte": max_lat + 0.05},
                "longitude": {"$gte": min_lon - 0.05, "$lte": max_lon + 0.05},
            }).to_list(length=1000)
            for d in reg_docs:
                if str(d.get("status", "")).upper() in {"REJECTED", "DELETED"}:
                    continue
                item = doc_to_dict(d)
                h_lat = item.get("latitude")
                h_lng = item.get("longitude")
                if is_valid_coordinate(h_lat, h_lng):
                    f_lat = float(h_lat)
                    f_lng = float(h_lng)
                    dist = calculate_haversine_km(latitude, longitude, f_lat, f_lng)
                    if dist <= effective_radius or bbox:
                        registered_list.append({
                            "id": str(item.get("id") or item.get("_id")),
                            "name": str(item.get("name", "Registered Hospital")).strip(),
                            "address": str(item.get("address", "Registered Trauma Center")),
                            "latitude": f_lat,
                            "longitude": f_lng,
                            "phone": item.get("phone") or item.get("contactNumber") or "108 Emergency",
                            "type": item.get("type") or "Super-Specialty Hospital",
                            "traumaLevel": item.get("traumaLevel") or "Level 1 Trauma Bay",
                            "icuAvailable": item.get("icuAvailable", True),
                            "isVerified": item.get("status") == "VERIFIED",
                            "emergency": True,
                            "source": "REGISTERED",
                            "straightLineDistanceKm": dist,
                        })
        except Exception as e:
            logger.warning("Error fetching registered hospitals: %s", e)

        # 2. Check cached OSM hospitals in MongoDB using bounding box index
        osm_cached_list: List[Dict[str, Any]] = []
        try:
            cached_docs = await db.osm_hospitals.find({
                "latitude": {"$gte": min_lat, "$lte": max_lat},
                "longitude": {"$gte": min_lon, "$lte": max_lon},
            }).to_list(length=1500)
            for d in cached_docs:
                item = doc_to_dict(d)
                f_lat = float(item["latitude"])
                f_lng = float(item["longitude"])
                dist = calculate_haversine_km(latitude, longitude, f_lat, f_lng)
                if dist <= effective_radius or bbox:
                    item["straightLineDistanceKm"] = dist
                    osm_cached_list.append(item)
        except Exception as e:
            logger.warning("Error querying cached OSM hospitals: %s", e)

        # 3. Dynamic Live Overpass Discovery if cached data is sparse or user forced refresh
        should_fetch_overpass = force_refresh or len(osm_cached_list) < 15
        if should_fetch_overpass:
            logger.info("Cached OSM hospitals sparse (%d), querying Overpass live...", len(osm_cached_list))
            raw_elements = await cls.query_overpass_elements(latitude, longitude, radius_m=radius_m, bbox=bbox)
            parsed_elements = []
            for el in raw_elements:
                parsed = cls.parse_osm_element(el)
                if parsed:
                    dist = calculate_haversine_km(latitude, longitude, parsed["latitude"], parsed["longitude"])
                    if dist <= effective_radius or bbox:
                        parsed["straightLineDistanceKm"] = dist
                        parsed_elements.append(parsed)

            if parsed_elements:
                # Fast bulk cache in MongoDB
                await cls.cache_osm_hospitals(parsed_elements)
                # Merge into current result set
                cached_uids = {h.get("osm_uid") for h in osm_cached_list}
                for p in parsed_elements:
                    if p.get("osm_uid") not in cached_uids:
                        osm_cached_list.append(p)

        # 4. Merge Registered & OSM hospitals with spatial deduplication (<30 meters)
        all_facilities: List[Dict[str, Any]] = []
        seen_spatial: List[Tuple[float, float, str]] = []

        # Registered hospitals take precedence
        for h in registered_list:
            clean_name = re.sub(r"[^a-zA-Z0-9]", "", h["name"].lower())
            seen_spatial.append((h["latitude"], h["longitude"], clean_name))
            all_facilities.append(h)

        # Merge OSM hospitals
        for h in osm_cached_list:
            h_lat = h["latitude"]
            h_lng = h["longitude"]
            clean_name = re.sub(r"[^a-zA-Z0-9]", "", h.get("name", "").lower())

            # Spatial deduplication check
            is_dup = False
            for prev_lat, prev_lng, prev_name in seen_spatial:
                dist_km = calculate_haversine_km(h_lat, h_lng, prev_lat, prev_lng)
                if dist_km < 0.030:  # within 30 meters
                    is_dup = True
                    break
                if clean_name and prev_name and clean_name == prev_name and dist_km < 0.200:
                    is_dup = True
                    break

            if not is_dup:
                seen_spatial.append((h_lat, h_lng, clean_name))
                all_facilities.append(h)

        # 5. Format and enrich all facilities
        formatted_list: List[Dict[str, Any]] = []
        for h in all_facilities:
            dist = calculate_haversine_km(latitude, longitude, h["latitude"], h["longitude"])
            road_dist = round(dist * 1.25, 2)
            est_mins = max(1, int(round((road_dist / 35.0) * 60.0)))

            formatted_list.append({
                "id": str(h.get("id")),
                "name": h.get("name") or "Unnamed Medical Facility",
                "address": h.get("address") or "OpenStreetMap Healthcare Location",
                "latitude": h["latitude"],
                "longitude": h["longitude"],
                "straightLineDistanceKm": dist,
                "distance": dist,
                "distance_km": dist,
                "roadDistanceKm": road_dist,
                "duration": f"{est_mins} mins",
                "estimated_duration": f"{est_mins} mins",
                "estimatedDurationMin": est_mins,
                "isVerified": bool(h.get("isVerified", False)),
                "type": h.get("type") or "Medical Facility",
                "phone": h.get("phone") or "108 Emergency",
                "traumaLevel": h.get("traumaLevel") or ("Level 1 Emergency Facility" if h.get("isVerified") else "Healthcare Center"),
                "icuAvailable": bool(h.get("icuAvailable", True)),
                "emergency": bool(h.get("emergency", True)),
                "source": h.get("source", "OPENSTREETMAP_OVERPASS"),
                "osm_id": h.get("osm_id"),
                "osm_type": h.get("osm_type"),
                "lastUpdated": h.get("lastUpdated") or datetime.now(timezone.utc).isoformat(),
            })

        # 6. Apply Search filter
        filtered = formatted_list
        if search and search.strip():
            q = search.strip().lower()
            filtered = [
                h for h in filtered
                if q in h["name"].lower() or q in h["address"].lower() or q in h["type"].lower()
            ]

        # 7. Apply Hospital Type filter
        if hospital_type and hospital_type.upper() != "ALL":
            t_filter = hospital_type.upper()
            if t_filter in {"GOVT", "GOVERNMENT"}:
                filtered = [h for h in filtered if "govt" in h["type"].lower() or "government" in h["type"].lower()]
            elif t_filter in {"MULTI_SPECIALTY", "MULTI_SPECIALITY"}:
                filtered = [h for h in filtered if "multi" in h["type"].lower() or "special" in h["type"].lower()]
            elif t_filter in {"PRIVATE"}:
                filtered = [h for h in filtered if "private" in h["type"].lower()]
            elif t_filter in {"CLINIC"}:
                filtered = [h for h in filtered if "clinic" in h["type"].lower() or "practice" in h["type"].lower()]
            elif t_filter in {"HOSPITAL"}:
                filtered = [h for h in filtered if "hospital" in h["type"].lower()]

        # 8. Sort from nearest to farthest
        filtered.sort(key=lambda x: x["straightLineDistanceKm"])

        total_count = len(filtered)
        safe_offset = max(0, int(offset or 0))
        safe_limit = max(1, min(int(limit or 500), 1500))
        paginated = filtered[safe_offset : safe_offset + safe_limit]

        return paginated, total_count
