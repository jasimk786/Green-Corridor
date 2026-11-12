# -*- coding: utf-8 -*-
"""Independent Multi-Ambulance Route Management Service.

Strictly separates Road-Level Route Management from Physical Junction FIFO Management:
- Maintains independent route sessions per ambulance/tripId.
- Detects real road-network geometric intersections and shared road segments.
- Distinguishes:
  1. ORDINARY_ROAD_INTERSECTION (normal street crossings away from physical junctions)
  2. SHARED_ROAD_SEGMENT (overlapping roadway segments along two routes)
  3. PHYSICAL_JUNCTION (overlap/approach near a configured traffic controller)
- Attempts OSRM alternative routing for one ambulance on shared-road overlaps while
  preserving its exact original hospital destination.
- NEVER automatically cancels, disables, or overwrites any ambulance trip/route.
"""

import logging
import math
import os
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from bson import ObjectId
import httpx

from app.database.mongodb import db
from app.realtime.event_broadcaster import broadcaster
from app.utils.geo import calculate_distance_km

logger = logging.getLogger("corridor.route_manager")

OSRM_BASE_URL = os.getenv("OSRM_BASE_URL", "https://router.project-osrm.org").rstrip("/")
SHARED_SEGMENT_THRESHOLD_M = 35.0
MAX_ACCEPTABLE_DETOUR_KM = 4.5
MAX_ACCEPTABLE_EXTRA_MIN = 6.0


def _to_local_xy_m(lat: float, lng: float, ref_lat: float, ref_lng: float) -> Tuple[float, float]:
    lat_rad = math.radians(ref_lat)
    x = (lng - ref_lng) * 111320.0 * math.cos(lat_rad)
    y = (lat - ref_lat) * 110540.0
    return x, y


def _segments_intersect_xy(
    a1: Tuple[float, float], a2: Tuple[float, float],
    b1: Tuple[float, float], b2: Tuple[float, float],
) -> Optional[Tuple[float, float]]:
    """Return intersection (x, y) if 2D segments a1-a2 and b1-b2 intersect, else None."""
    x1, y1 = a1
    x2, y2 = a2
    x3, y3 = b1
    x4, y4 = b2

    denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
    if abs(denom) < 1e-9:
        return None

    t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom
    u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom

    if 0.0 <= t <= 1.0 and 0.0 <= u <= 1.0:
        return (x1 + t * (x2 - x1), y1 + t * (y2 - y1))
    return None


def _point_to_segment_distance_m(
    p: Tuple[float, float], a: Tuple[float, float], b: Tuple[float, float]
) -> float:
    px, py = p
    ax, ay = a
    bx, by = b
    dx = bx - ax
    dy = by - ay
    l2 = dx * dx + dy * dy
    if l2 <= 1e-9:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def _resample_route(coords: List[List[float]], max_points: int = 80) -> List[List[float]]:
    if len(coords) <= max_points:
        return coords
    step = max(1, len(coords) // max_points)
    sampled = coords[::step]
    if sampled[-1] != coords[-1]:
        sampled.append(coords[-1])
    return sampled


def _extract_junction_center(junc: Dict[str, Any]) -> Optional[Tuple[float, float]]:
    lat = junc.get("latitude")
    lng = junc.get("longitude")
    if lat is not None and lng is not None:
        return float(lat), float(lng)
    approaches = junc.get("approaches") or {}
    lats = [float(a["latitude"]) for a in approaches.values() if a.get("latitude") is not None]
    lngs = [float(a["longitude"]) for a in approaches.values() if a.get("longitude") is not None]
    if lats and lngs:
        return sum(lats) / len(lats), sum(lngs) / len(lngs)
    return None


class RouteManagementService:
    """Manages independent ambulance routes and geometric road-conflict resolution."""

    @classmethod
    def analyze_route_pair_geometry(
        cls,
        coords_a: List[List[float]],
        coords_b: List[List[float]],
        physical_junctions: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """
        Inspect two driving route polylines to detect geometric crossings and shared road segments,
        cleanly distinguishing ordinary street intersections, shared road segments, and physical junctions.
        """
        if not coords_a or len(coords_a) < 2 or not coords_b or len(coords_b) < 2:
            return {
                "hasConflict": False,
                "conflictType": "SEPARATE",
                "intersectionPoints": [],
                "sharedPointsCount": 0,
                "nearJunctionIds": [],
                "requiresJunctionFifo": False,
            }

        pts_a = _resample_route(coords_a)
        pts_b = _resample_route(coords_b)
        ref_lat = float(pts_a[0][0])
        ref_lng = float(pts_a[0][1])

        xy_a = [_to_local_xy_m(float(p[0]), float(p[1]), ref_lat, ref_lng) for p in pts_a]
        xy_b = [_to_local_xy_m(float(p[0]), float(p[1]), ref_lat, ref_lng) for p in pts_b]

        lat_rad = math.radians(ref_lat)
        inv_lat = 1.0 / 110540.0
        inv_lng = 1.0 / max(1.0, 111320.0 * math.cos(lat_rad))

        intersections: List[List[float]] = []
        for i in range(len(xy_a) - 1):
            for j in range(len(xy_b) - 1):
                hit = _segments_intersect_xy(xy_a[i], xy_a[i + 1], xy_b[j], xy_b[j + 1])
                if hit:
                    h_lat = round(ref_lat + hit[1] * inv_lat, 6)
                    h_lng = round(ref_lng + hit[0] * inv_lng, 6)
                    if not any(calculate_distance_km(h_lat, h_lng, p[0], p[1]) < 0.03 for p in intersections):
                        intersections.append([h_lat, h_lng])

        shared_points: List[List[float]] = []
        for idx_a, pa in enumerate(xy_a):
            min_d = min(
                _point_to_segment_distance_m(pa, xy_b[j], xy_b[j + 1])
                for j in range(len(xy_b) - 1)
            )
            if min_d <= SHARED_SEGMENT_THRESHOLD_M:
                shared_points.append([float(pts_a[idx_a][0]), float(pts_a[idx_a][1])])

        near_junction_ids: List[str] = []
        if physical_junctions:
            probe_points = intersections + shared_points
            for junc in physical_junctions:
                center = _extract_junction_center(junc)
                if not center:
                    continue
                j_id = str(junc.get("junction_id") or junc.get("_id"))
                j_rad_km = float(junc.get("activation_radius_m") or 500.0) / 1000.0
                if any(calculate_distance_km(pt[0], pt[1], center[0], center[1]) <= j_rad_km for pt in probe_points):
                    if j_id not in near_junction_ids:
                        near_junction_ids.append(j_id)

        if near_junction_ids:
            conflict_type = "PHYSICAL_JUNCTION"
        elif len(shared_points) >= 3:
            conflict_type = "SHARED_ROAD_SEGMENT"
        elif len(intersections) > 0:
            conflict_type = "ORDINARY_ROAD_INTERSECTION"
        else:
            conflict_type = "SEPARATE"

        return {
            "hasConflict": conflict_type != "SEPARATE",
            "conflictType": conflict_type,
            "intersectionPoints": intersections[:10],
            "sharedPointsCount": len(shared_points),
            "nearJunctionIds": near_junction_ids,
            "requiresJunctionFifo": conflict_type == "PHYSICAL_JUNCTION",
        }

    @classmethod
    async def recalculate_route_for_trip(
        cls,
        trip_id: str,
        new_route_coords: List[List[float]],
        reason: str = "Route deviation recalculation",
        new_distance_km: Optional[float] = None,
        new_eta_min: Optional[float] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Recalculate ONLY the specified trip's route while preserving its hospital destination
        and never modifying or cancelling any other active ambulance.
        """
        valid_coords = (
            isinstance(new_route_coords, list)
            and len(new_route_coords) >= 2
            and all(
                isinstance(pt, (list, tuple))
                and len(pt) >= 2
                and isinstance(pt[0], (int, float))
                and isinstance(pt[1], (int, float))
                and not isinstance(pt[0], bool)
                and not isinstance(pt[1], bool)
                and pt[0] == pt[0]
                and pt[1] == pt[1]
                and -90.0 <= float(pt[0]) <= 90.0
                and -180.0 <= float(pt[1]) <= 180.0
                for pt in new_route_coords
            )
        )
        if not valid_coords:
            return None

        query = {"_id": ObjectId(trip_id)} if ObjectId.is_valid(trip_id) else {"_id": trip_id}
        trip = await db.trips.find_one({**query, "status": "ACTIVE"})
        if not trip:
            return None

        from app.services.corridor_intelligence_service import CorridorIntelligenceService

        # Release only junctions this specific trip holds that are no longer ahead on its new path
        await CorridorIntelligenceService.handle_route_deviation(str(trip["_id"]), new_route_coords)
        await CorridorIntelligenceService.refresh_predictive_priorities()

        route_meta = dict(trip.get("route") or {})
        if new_distance_km is not None:
            route_meta["distanceKm"] = round(float(new_distance_km), 2)
        if new_eta_min is not None:
            route_meta["etaMin"] = round(float(new_eta_min), 1)
        route_meta["lastSwitchReason"] = reason
        route_meta["lastSwitchedAt"] = datetime.now(timezone.utc).isoformat()
        route_meta["switchCount"] = int(route_meta.get("switchCount") or 0) + 1

        await db.trips.update_one(
            {"_id": trip["_id"]},
            {
                "$set": {
                    "routeCoordinates": new_route_coords,
                    "approvedRouteCoordinates": new_route_coords,
                    "route": route_meta,
                    "remainingDistanceKm": route_meta.get("distanceKm"),
                    "remainingEtaMin": route_meta.get("etaMin"),
                    "updatedAt": datetime.utcnow(),
                }
            },
        )
        return await db.trips.find_one({"_id": trip["_id"]})

    @classmethod
    async def attempt_alternative_route_for_overlap(
        cls,
        secondary_trip: Dict[str, Any],
        primary_trip: Dict[str, Any],
        analysis: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Attempt an OSRM alternative route for secondary_trip to minimize road overlap with primary_trip,
        strictly preserving secondary_trip's hospitalId/destination and keeping it ACTIVE even if none exists.
        """
        trip_id = str(secondary_trip["_id"])
        amb_id = str(secondary_trip.get("ambulanceNumber") or trip_id[:8])
        dest = secondary_trip.get("destination") or {}
        dest_lat = dest.get("latitude")
        dest_lng = dest.get("longitude")
        last_loc = secondary_trip.get("lastLocation") or secondary_trip.get("startLocation")

        if not last_loc or dest_lat is None or dest_lng is None:
            return {"reroute_activated": False, "reason": "MISSING_COORDINATES", "status": "ACTIVE"}

        curr_lat = float(last_loc["latitude"])
        curr_lng = float(last_loc["longitude"])
        d_lat = float(dest_lat)
        d_lng = float(dest_lng)

        orig_coords = secondary_trip.get("routeCoordinates") or secondary_trip.get("approvedRouteCoordinates") or []
        primary_coords = primary_trip.get("routeCoordinates") or primary_trip.get("approvedRouteCoordinates") or []
        orig_dist_km = float(
            secondary_trip.get("remainingDistanceKm")
            or (secondary_trip.get("route") or {}).get("distanceKm")
            or calculate_distance_km(curr_lat, curr_lng, d_lat, d_lng)
        )
        orig_dur_min = float(
            secondary_trip.get("remainingEtaMin")
            or (secondary_trip.get("route") or {}).get("etaMin")
            or max(1.0, round(orig_dist_km / 35.0 * 60.0, 1))
        )

        # Already rerouted once for overlap; keep active without churn
        if secondary_trip.get("activeRouteType") == "ALTERNATIVE_AUTOMATIC":
            return {"reroute_activated": False, "reason": "ALREADY_REROUTED", "status": "ACTIVE"}

        osrm_url = (
            f"{OSRM_BASE_URL}/route/v1/driving/"
            f"{curr_lng},{curr_lat};{d_lng},{d_lat}"
            f"?overview=full&geometries=geojson&alternatives=true"
        )

        best_alt = None
        orig_shared = analysis.get("sharedPointsCount", 0)
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                resp = await client.get(osrm_url)
                if resp.status_code == 200:
                    for r in resp.json().get("routes", []):
                        c_list = [[lat, lng] for lng, lat in r.get("geometry", {}).get("coordinates", [])]
                        if len(c_list) < 2:
                            continue
                        alt_dist = round(float(r.get("distance", 0)) / 1000.0, 2)
                        alt_dur = round(float(r.get("duration", 0)) / 60.0, 1)
                        if (alt_dist - orig_dist_km) > MAX_ACCEPTABLE_DETOUR_KM or (alt_dur - orig_dur_min) > MAX_ACCEPTABLE_EXTRA_MIN:
                            continue
                        alt_eval = cls.analyze_route_pair_geometry(c_list, primary_coords, [])
                        if alt_eval["sharedPointsCount"] < orig_shared:
                            best_alt = {"coordinates": c_list, "distanceKm": alt_dist, "durationMin": alt_dur}
                            break
        except Exception as exc:
            logger.debug("Alternative OSRM check skipped/failed: %s", exc)

        if best_alt:
            now_iso = datetime.now(timezone.utc).isoformat()
            updated_trip = await cls.recalculate_route_for_trip(
                trip_id=trip_id,
                new_route_coords=best_alt["coordinates"],
                reason=f"Avoided shared road overlap with {primary_trip.get('ambulanceNumber', 'competing ambulance')}",
                new_distance_km=best_alt["distanceKm"],
                new_eta_min=best_alt["durationMin"],
            )
            if updated_trip:
                await db.trips.update_one(
                    {"_id": updated_trip["_id"]},
                    {
                        "$set": {
                            "originalRouteCoordinates": secondary_trip.get("originalRouteCoordinates") or orig_coords,
                            "activeRouteType": "ALTERNATIVE_AUTOMATIC",
                            "conflictResolution": "ALTERNATIVE_ROUTE_ACTIVE",
                        }
                    },
                )
            await broadcaster.broadcast("route:alternative_activated", {
                "tripId": trip_id,
                "ambulanceNumber": amb_id,
                "hospitalId": secondary_trip.get("hospitalId"),
                "hospitalName": secondary_trip.get("hospitalName"),
                "newRouteCoordinates": best_alt["coordinates"],
                "originalRouteCoordinates": orig_coords,
                "newDistanceKm": best_alt["distanceKm"],
                "newEtaMin": best_alt["durationMin"],
                "timestamp": now_iso,
            }, target_trip_id=trip_id)
            return {
                "reroute_activated": True,
                "new_distance_km": best_alt["distanceKm"],
                "new_eta_min": best_alt["durationMin"],
                "hospital_preserved": True,
                "status": "ACTIVE",
            }

        # Fallback: NO alternative route found -> KEEP BOTH ACTIVE! Never cancel!
        await db.trips.update_one(
            {"_id": secondary_trip["_id"]},
            {"$set": {"conflictResolution": "COORDINATED_DUAL_ACTIVE", "updatedAt": datetime.utcnow()}},
        )
        return {
            "reroute_activated": False,
            "reason": "NO_ALTERNATIVE_ROUTE_MAINTAINING_BOTH_ACTIVE",
            "hospital_preserved": True,
            "status": "ACTIVE",
        }

    @classmethod
    async def coordinate_active_routes(cls, trigger_trip_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """
        Inspect all simultaneously ACTIVE trips, detect geometric overlaps/intersections,
        attempt alternative routing on shared-road overlaps where feasible, and NEVER cancel any route.
        """
        active_trips = await db.trips.find({"status": "ACTIVE"}).to_list(length=50)
        if len(active_trips) < 2:
            return []

        junctions = await db.junctions.find({"active": {"$ne": False}}).to_list(length=200)
        conflicts: List[Dict[str, Any]] = []

        for i in range(len(active_trips)):
            for j in range(i + 1, len(active_trips)):
                t1 = active_trips[i]
                t2 = active_trips[j]
                c1 = t1.get("routeCoordinates") or t1.get("approvedRouteCoordinates") or []
                c2 = t2.get("routeCoordinates") or t2.get("approvedRouteCoordinates") or []
                analysis = cls.analyze_route_pair_geometry(c1, c2, junctions)
                if not analysis["hasConflict"]:
                    continue

                reroute_info = {"reroute_activated": False, "status": "ACTIVE"}
                # Attempt alternative route only when roads genuinely overlap on shared segments
                # (Ordinary street crossing or already at destination keeps both active cleanly)
                if analysis["conflictType"] in {"SHARED_ROAD_SEGMENT", "PHYSICAL_JUNCTION"}:
                    secondary = t2 if str(t1["_id"]) == str(trigger_trip_id or t1["_id"]) else t1
                    primary = t1 if secondary is t2 else t2
                    reroute_info = await cls.attempt_alternative_route_for_overlap(secondary, primary, analysis)

                event = {
                    "tripAId": str(t1["_id"]),
                    "ambulanceA": t1.get("ambulanceNumber"),
                    "hospitalA": t1.get("hospitalName"),
                    "tripBId": str(t2["_id"]),
                    "ambulanceB": t2.get("ambulanceNumber"),
                    "hospitalB": t2.get("hospitalName"),
                    "conflictType": analysis["conflictType"],
                    "requiresJunctionFifo": analysis["requiresJunctionFifo"],
                    "nearJunctionIds": analysis["nearJunctionIds"],
                    "intersectionPoints": analysis["intersectionPoints"],
                    "sharedPointsCount": analysis["sharedPointsCount"],
                    "rerouteActivated": reroute_info.get("reroute_activated", False),
                    "bothRoutesActive": True,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                }
                conflicts.append(event)
                await broadcaster.broadcast("route:road_conflict_detected", event)

        return conflicts

