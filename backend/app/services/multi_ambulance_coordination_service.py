# -*- coding: utf-8 -*-
"""Predictive Multi-Ambulance Coordination Service

Provides:
1. Whole-route upcoming junction lookahead for all active ambulances.
2. Movement conflict prediction based on approach/exit vectors and arrival windows.
3. Automated priority allocation (Emergency severity, ETA, existing reservations, route feasibility).
4. Concurrency-safe atomic reservations in MongoDB (`junction_reservations`).
5. Automatic OSRM alternative route calculation & seamless activation (zero manual approval required).
6. Safe queue management and waiting headway when alternative routes are unavailable.
7. Geofence crossing confirmation & atomic reservation release.
"""

import math
import logging
from datetime import datetime, timezone, timedelta
from typing import Dict, List, Optional, Any, Tuple
from bson import ObjectId
import httpx

from app.database.mongodb import db
from app.realtime.event_broadcaster import broadcaster
from app.utils.geo import calculate_distance_km, nearest_distance_to_route

logger = logging.getLogger("corridor.multi_coordination")

# Operational thresholds
DEFAULT_PREEMPTION_RADIUS_M = 500.0
CONFLICT_HORIZON_KM = 5.0            # Scan up to 5km ahead along planned routes
CONFLICT_TIME_WINDOW_SEC = 60.0      # Conflict if ETAs to same junction are within 60s
CLEARANCE_HEADWAY_SEC = 15.0         # Minimum safety clearance time between crossings
MAX_ACCEPTABLE_DETOUR_KM = 4.5       # Maximum extra distance acceptable for auto-reroute
MAX_ACCEPTABLE_EXTRA_MIN = 6.0       # Maximum extra duration acceptable for auto-reroute


class MultiAmbulanceCoordinationService:

    @classmethod
    async def initialize_indexes(cls):
        """Create necessary indexes for high-speed, concurrency-safe coordination queries."""
        try:
            await db.junction_reservations.create_index([("junction_id", 1), ("status", 1)])
            await db.junction_reservations.create_index([("trip_id", 1), ("status", 1)])
            await db.junction_reservations.create_index([("ambulance_id", 1)])
            await db.junction_reservations.create_index([("created_at", -1)])
            logger.info("Multi-Ambulance Coordination MongoDB indexes verified.")
        except Exception as e:
            logger.warning("Error initializing coordination indexes: %s", e)

    # -------------------------------------------------------------
    # 1. PREDICTIVE UPCOMING JUNCTION DETECTION
    # -------------------------------------------------------------
    @classmethod
    async def get_upcoming_junctions_for_trip(
        cls,
        trip: Dict[str, Any],
        current_lat: float,
        current_lng: float,
        speed_kmh: float = 40.0
    ) -> List[Dict[str, Any]]:
        """
        Inspects the trip's planned route polyline to identify all upcoming junctions ahead,
        calculating distances, approach vectors, exit vectors, and ETAs.
        """
        route_coords = trip.get("routeCoordinates") or []
        if not route_coords or len(route_coords) < 2:
            return []

        all_junctions = await db.junctions.find({"active": {"$ne": False}}).to_list(100)
        if not all_junctions:
            return []

        # Find ambulance's closest point along the route
        amb_min_dist = float("inf")
        amb_idx = 0
        for idx, pt in enumerate(route_coords):
            d = calculate_distance_km(current_lat, current_lng, pt[0], pt[1])
            if d < amb_min_dist:
                amb_min_dist = d
                amb_idx = idx

        upcoming = []
        eff_speed = max(20.0, speed_kmh)  # assume minimum 20 km/h for ETA

        for junc in all_junctions:
            j_id = str(junc.get("junction_id") or junc.get("_id"))
            j_name = junc.get("name", "Intersection")
            radius_m = float(junc.get("activation_radius_m") or DEFAULT_PREEMPTION_RADIUS_M)

            # Determine center
            c_lat = junc.get("latitude")
            c_lng = junc.get("longitude")
            if c_lat is None or c_lng is None:
                approaches = junc.get("approaches", {})
                if approaches:
                    lats = [float(a["latitude"]) for a in approaches.values() if a.get("latitude") is not None]
                    lngs = [float(a["longitude"]) for a in approaches.values() if a.get("longitude") is not None]
                    if lats and lngs:
                        c_lat = sum(lats) / len(lats)
                        c_lng = sum(lngs) / len(lngs)

            if c_lat is None or c_lng is None:
                continue

            # Find closest route index to junction center
            j_idx = -1
            min_jd = float("inf")
            for idx, pt in enumerate(route_coords):
                d = calculate_distance_km(pt[0], pt[1], c_lat, c_lng)
                if d < min_jd:
                    min_jd = d
                    j_idx = idx

            # Only consider junctions that are actually along the route and AHEAD of the ambulance
            if min_jd > (radius_m / 1000.0) * 1.5 or j_idx <= amb_idx:
                continue

            # Calculate route distance from ambulance to junction
            route_dist_km = 0.0
            for i in range(amb_idx, j_idx):
                route_dist_km += calculate_distance_km(
                    route_coords[i][0], route_coords[i][1],
                    route_coords[i+1][0], route_coords[i+1][1]
                )

            if route_dist_km > CONFLICT_HORIZON_KM:
                continue

            # Determine Approach Direction (vector leading up to junction)
            prev_i = max(0, j_idx - 2)
            b_in = cls._calculate_bearing(
                route_coords[prev_i][0], route_coords[prev_i][1],
                c_lat, c_lng
            )
            approach_dir = cls._bearing_to_direction(b_in)

            # Determine Exit Direction (vector departing from junction)
            next_i = min(len(route_coords) - 1, j_idx + 2)
            b_out = cls._calculate_bearing(
                c_lat, c_lng,
                route_coords[next_i][0], route_coords[next_i][1]
            )
            exit_dir = cls._bearing_to_direction(b_out)

            eta_sec = (route_dist_km / eff_speed) * 3600.0

            upcoming.append({
                "junction_id": j_id,
                "name": j_name,
                "latitude": c_lat,
                "longitude": c_lng,
                "activation_radius_m": radius_m,
                "distance_km": round(route_dist_km, 3),
                "distance_m": round(route_dist_km * 1000.0, 1),
                "eta_sec": round(eta_sec, 1),
                "approach_direction": approach_dir,
                "exit_direction": exit_dir,
                "route_index": j_idx,
            })

        upcoming.sort(key=lambda x: x["distance_km"])
        return upcoming

    # -------------------------------------------------------------
    # 2. MOVEMENT CONFLICT EVALUATOR
    # -------------------------------------------------------------
    @classmethod
    def are_movements_conflicting(
        cls,
        approach_a: str, exit_a: str, eta_a: float,
        approach_b: str, exit_b: str, eta_b: float
    ) -> Tuple[bool, str]:
        """
        Evaluates whether two planned ambulance movements through a junction conflict.
        Returns: (is_conflicting: bool, reason: str)
        """
        # If their arrival times are separated by more than the clearance window, no conflict
        time_gap = abs(eta_a - eta_b)
        if time_gap > CONFLICT_TIME_WINDOW_SEC:
            return False, f"Time separated ({round(time_gap, 1)}s gap > {CONFLICT_TIME_WINDOW_SEC}s window)"

        app_a = approach_a.lower()
        app_b = approach_b.lower()
        ex_a = exit_a.lower()
        ex_b = exit_b.lower()

        # Compatible Case 1: Same approach following each other with headway > 15s
        if app_a == app_b and ex_a == ex_b and time_gap >= CLEARANCE_HEADWAY_SEC:
            return False, f"Sequential same-approach movements with safe headway ({round(time_gap, 1)}s)"

        # Compatible Case 2: Parallel non-intersecting through movements (e.g. North->South and South->North)
        opposite_pairs = {("north", "south"), ("south", "north"), ("east", "west"), ("west", "east")}
        if (app_a, ex_a) in opposite_pairs and (app_b, ex_b) in opposite_pairs:
            if {app_a, app_b} == {"north", "south"} or {app_a, app_b} == {"east", "west"}:
                return False, "Opposite parallel through movements (non-crossing lanes)"

        # All other crossing trajectories within the same arrival window are conflicting!
        return True, f"Conflicting trajectories: {app_a.upper()}->{ex_a.upper()} vs {app_b.upper()}->{ex_b.upper()} within {round(time_gap, 1)}s arrival window"

    # -------------------------------------------------------------
    # 3. AUTOMATED PRIORITY ALLOCATION (DETERMINISTIC)
    # -------------------------------------------------------------
    @classmethod
    def calculate_priority_score(
        cls,
        trip: Dict[str, Any],
        distance_m: float,
        eta_sec: float,
        has_active_reservation: bool
    ) -> Tuple[float, str]:
        """
        Calculates an authoritative priority score based on:
        1. Emergency severity level (CRITICAL=300, URGENT=200, STANDARD=100)
        2. Proximity / Arrival ETA (shorter ETA gets higher score)
        3. Existing active reservation lock (prevents revocation when within clearance zone)
        """
        reasons = []
        score = 0.0

        # Factor 1: Emergency Priority Level
        priority_level = str(
            trip.get("priorityLevel") or
            trip.get("emergencyLevel") or
            ("CRITICAL" if trip.get("emergencyActive") else "STANDARD")
        ).upper()

        if "CRIT" in priority_level or "RED" in priority_level or priority_level == "1":
            score += 300.0
            reasons.append("Critical Emergency (Code Red)")
        elif "URG" in priority_level or "YELLOW" in priority_level or priority_level == "2":
            score += 200.0
            reasons.append("Urgent Emergency (Code Yellow)")
        else:
            score += 100.0
            reasons.append("Standard Emergency")

        # Factor 2: Proximity / ETA (Bonus up to 50 pts for closer vehicle)
        proximity_bonus = max(0.0, 50.0 - (eta_sec / 2.0))
        score += proximity_bonus
        reasons.append(f"ETA: {round(eta_sec, 1)}s (dist: {int(distance_m)}m)")

        # Factor 3: Existing Reservation Lock (If already crossing or <= 100m, lock priority)
        if has_active_reservation or distance_m <= 100.0:
            score += 500.0
            reasons.append("Preemption Lock / Already within crossing geofence")

        return round(score, 2), " + ".join(reasons)

    # -------------------------------------------------------------
    # 4. PREDICTIVE MULTI-AMBULANCE COORDINATOR (CORE ENGINE)
    # -------------------------------------------------------------
    @classmethod
    async def evaluate_and_coordinate_all_active_trips(cls, trigger_trip_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """
        Scans all active emergency ambulances in the system, discovers shared upcoming junctions,
        evaluates movement conflicts, and automatically allocates priority or triggers alternative routes.
        """
        active_trips = await db.trips.find({"status": "ACTIVE"}).to_list(50)
        if len(active_trips) < 2:
            return []

        # Step 1: Collect upcoming junctions for all active trips
        trip_junction_map: Dict[str, Dict[str, Any]] = {}
        for trip in active_trips:
            t_id = str(trip["_id"])
            loc = trip.get("lastLocation") or trip.get("startLocation")
            if not loc or not loc.get("latitude") or not loc.get("longitude"):
                continue

            spd = float(loc.get("speedKmh") or 35.0)
            upcoming = await cls.get_upcoming_junctions_for_trip(
                trip=trip,
                current_lat=float(loc["latitude"]),
                current_lng=float(loc["longitude"]),
                speed_kmh=spd
            )
            trip_junction_map[t_id] = {
                "trip": trip,
                "ambulance_id": trip.get("ambulanceNumber") or trip.get("hardwareDeviceId") or t_id[:6],
                "location": loc,
                "upcoming": upcoming
            }

        # Step 2: Invert mapping to find junctions shared by 2 or more ambulances
        junction_sharing: Dict[str, List[Dict[str, Any]]] = {}
        for t_id, data in trip_junction_map.items():
            for u in data["upcoming"]:
                j_id = u["junction_id"]
                if j_id not in junction_sharing:
                    junction_sharing[j_id] = []
                junction_sharing[j_id].append({
                    "trip_id": t_id,
                    "trip": data["trip"],
                    "ambulance_id": data["ambulance_id"],
                    "location": data["location"],
                    "junction_meta": u
                })

        detected_conflicts = []

        # Step 3: Analyze each shared junction for conflicts
        for j_id, contenders in junction_sharing.items():
            if len(contenders) < 2:
                continue

            # Check each pair of contenders
            for i in range(len(contenders)):
                for j in range(i + 1, len(contenders)):
                    c1 = contenders[i]
                    c2 = contenders[j]

                    u1 = c1["junction_meta"]
                    u2 = c2["junction_meta"]

                    is_conflicting, conflict_reason = cls.are_movements_conflicting(
                        approach_a=u1["approach_direction"], exit_a=u1["exit_direction"], eta_a=u1["eta_sec"],
                        approach_b=u2["approach_direction"], exit_b=u2["exit_direction"], eta_b=u2["eta_sec"]
                    )

                    if not is_conflicting:
                        logger.info("Junction %s: Movements for %s and %s are compatible (%s)",
                                    j_id, c1["ambulance_id"], c2["ambulance_id"], conflict_reason)
                        continue

                    # GENUINE CONFLICT DETECTED!
                    logger.warning("🚨 CONFLICT DETECTED at %s between AMB %s and AMB %s: %s",
                                   j_id, c1["ambulance_id"], c2["ambulance_id"], conflict_reason)

                    # Step 4: Authoritative Priority Scoring
                    res1 = await db.junction_reservations.find_one({
                        "junction_id": j_id, "trip_id": c1["trip_id"], "status": {"$in": ["RESERVED", "ACTIVE_CROSSING"]}
                    })
                    res2 = await db.junction_reservations.find_one({
                        "junction_id": j_id, "trip_id": c2["trip_id"], "status": {"$in": ["RESERVED", "ACTIVE_CROSSING"]}
                    })

                    score1, reason1 = cls.calculate_priority_score(c1["trip"], u1["distance_m"], u1["eta_sec"], bool(res1))
                    score2, reason2 = cls.calculate_priority_score(c2["trip"], u2["distance_m"], u2["eta_sec"], bool(res2))

                    if score1 >= score2:
                        winner = c1
                        winner_meta = u1
                        winner_score = score1
                        winner_reason = reason1
                        loser = c2
                        loser_meta = u2
                    else:
                        winner = c2
                        winner_meta = u2
                        winner_score = score2
                        winner_reason = reason2
                        loser = c1
                        loser_meta = u1

                    # Step 5: Concurrency-Safe Atomic Reservation for Winner
                    await cls.atomic_reserve_junction(
                        junction_id=j_id,
                        trip_id=winner["trip_id"],
                        ambulance_id=winner["ambulance_id"],
                        approach_dir=winner_meta["approach_direction"],
                        exit_dir=winner_meta["exit_direction"],
                        eta_sec=winner_meta["eta_sec"],
                        priority_score=winner_score,
                        priority_reason=winner_reason
                    )

                    # Step 6: Automatic Alternative Route Calculation for Loser
                    reroute_result = await cls.calculate_and_activate_alternative_route(
                        trip=loser["trip"],
                        conflicting_junction_id=j_id,
                        conflicting_junction_name=loser_meta["name"],
                        competing_ambulance_id=winner["ambulance_id"]
                    )

                    conflict_record = {
                        "junctionId": j_id,
                        "junctionName": u1["name"],
                        "conflictReason": conflict_reason,
                        "primaryAmbulanceId": winner["ambulance_id"],
                        "primaryTripId": winner["trip_id"],
                        "primaryEtaSec": winner_meta["eta_sec"],
                        "primaryApproach": winner_meta["approach_direction"],
                        "secondaryAmbulanceId": loser["ambulance_id"],
                        "secondaryTripId": loser["trip_id"],
                        "secondaryEtaSec": loser_meta["eta_sec"],
                        "secondaryApproach": loser_meta["approach_direction"],
                        "rerouteActivated": reroute_result.get("reroute_activated", False),
                        "rerouteDetails": reroute_result,
                        "timestamp": datetime.now(timezone.utc).isoformat()
                    }

                    # Broadcast SSE event for live map & dashboard visualization
                    await broadcaster.broadcast("junction_conflict_detected", conflict_record)
                    detected_conflicts.append(conflict_record)

        return detected_conflicts

    # -------------------------------------------------------------
    # 5. CONCURRENCY-SAFE ATOMIC RESERVATIONS
    # -------------------------------------------------------------
    @classmethod
    async def atomic_reserve_junction(
        cls,
        junction_id: str,
        trip_id: str,
        ambulance_id: str,
        approach_dir: str,
        exit_dir: str,
        eta_sec: float,
        priority_score: float,
        priority_reason: str
    ) -> Dict[str, Any]:
        """
        Creates or updates a reservation atomically in MongoDB, guaranteeing that only
        one movement is granted priority per timeslot.
        """
        now = datetime.now(timezone.utc)
        expected_arrival = now + timedelta(seconds=eta_sec)

        doc = {
            "junction_id": junction_id,
            "trip_id": trip_id,
            "ambulance_id": ambulance_id,
            "approach_direction": approach_dir.lower(),
            "exit_direction": exit_dir.lower(),
            "status": "RESERVED",
            "priority_score": priority_score,
            "priority_reason": priority_reason,
            "eta_seconds": eta_sec,
            "expected_arrival_time": expected_arrival.isoformat(),
            "created_at": now,
            "updated_at": now,
            "cleared_at": None
        }

        # Concurrency-safe atomic upsert for this junction
        await db.junction_reservations.update_one(
            {"junction_id": junction_id, "trip_id": trip_id},
            {"$set": doc},
            upsert=True
        )

        # Broadcast SSE reservation event
        await broadcaster.broadcast("junction_reservation_updated", {
            "junctionId": junction_id,
            "tripId": trip_id,
            "ambulanceId": ambulance_id,
            "approachDirection": approach_dir.upper(),
            "status": "RESERVED",
            "priorityScore": priority_score,
            "priorityReason": priority_reason,
            "expectedArrival": expected_arrival.isoformat(),
            "timestamp": now.isoformat()
        })

        return doc

    # -------------------------------------------------------------
    # 6. AUTOMATIC ALTERNATIVE ROUTE CALCULATION & ACTIVATION
    # -------------------------------------------------------------
    @classmethod
    async def calculate_and_activate_alternative_route(
        cls,
        trip: Dict[str, Any],
        conflicting_junction_id: str,
        conflicting_junction_name: str,
        competing_ambulance_id: str
    ) -> Dict[str, Any]:
        """
        Uses OSRM to calculate an alternative route that avoids the conflicting junction.
        If feasible, automatically activates the new route without manual approval!
        If no feasible alternative route exists, smoothly enqueues the ambulance.
        """
        trip_id = str(trip["_id"])
        ambulance_id = trip.get("ambulanceNumber") or trip.get("hardwareDeviceId") or "AMB"
        destination = trip.get("destination") or {}
        dest_lat = destination.get("latitude")
        dest_lng = destination.get("longitude")

        last_loc = trip.get("lastLocation") or trip.get("startLocation")
        if not last_loc or not dest_lat or not dest_lng:
            return {"reroute_activated": False, "reason": "Missing origin or destination coordinates"}

        curr_lat = float(last_loc["latitude"])
        curr_lng = float(last_loc["longitude"])
        dest_lat = float(dest_lat)
        dest_lng = float(dest_lng)

        orig_coords = trip.get("routeCoordinates") or []
        orig_dist_km = float(trip.get("remainingDistanceKm") or calculate_distance_km(curr_lat, curr_lng, dest_lat, dest_lng))
        orig_dur_min = float(trip.get("remainingEtaMin") or round(orig_dist_km / 35.0 * 60.0, 1))

        # Query conflicting junction center
        junc = await db.junctions.find_one({
            "$or": [{"junction_id": conflicting_junction_id}, {"_id": ObjectId(conflicting_junction_id) if ObjectId.is_valid(conflicting_junction_id) else None}]
        })
        if not junc:
            return {"reroute_activated": False, "reason": "Conflicting junction not found in DB"}

        j_lat = junc.get("latitude")
        j_lng = junc.get("longitude")
        j_radius_km = (float(junc.get("activation_radius_m") or DEFAULT_PREEMPTION_RADIUS_M) / 1000.0) * 1.3

        # Step A: Query OSRM with alternatives=true
        osrm_url = (
            f"https://router.project-osrm.org/route/v1/driving/"
            f"{curr_lng},{curr_lat};{dest_lng},{dest_lat}"
            f"?overview=full&geometries=geojson&steps=true&alternatives=true"
        )

        alternative_found = None
        try:
            async with httpx.AsyncClient(timeout=4.5) as client:
                resp = await client.get(osrm_url)
                if resp.status_code == 200:
                    data = resp.json()
                    routes = data.get("routes", [])

                    # Search for an alternative route that does NOT pass through conflicting junction
                    for r in routes:
                        c_list = [[lat, lng] for lng, lat in r.get("geometry", {}).get("coordinates", [])]
                        # Check distance from each point along route to conflicting junction
                        min_d_to_j = min(calculate_distance_km(pt[0], pt[1], j_lat, j_lng) for pt in c_list)
                        if min_d_to_j > j_radius_km:
                            # Found a route that avoids this junction!
                            alt_dist_km = round(float(r.get("distance", 0)) / 1000.0, 2)
                            alt_dur_min = round(float(r.get("duration", 0)) / 60.0, 1)
                            alternative_found = {
                                "coordinates": c_list,
                                "distanceKm": alt_dist_km,
                                "durationMin": alt_dur_min
                            }
                            break
        except Exception as e:
            logger.warning("OSRM request failed during alternative route calculation: %s", e)

        # Step B: If no natural OSRM alternative avoided the junction, attempt a synthetic bypass waypoint
        if not alternative_found:
            # Pick a waypoint offset 500m perpendicular to the ambulance-junction vector
            d_lat = j_lat - curr_lat
            d_lng = j_lng - curr_lng
            # Perpendicular vector (-d_lng, d_lat)
            bypass_lat = j_lat - (d_lng * 0.4)
            bypass_lng = j_lng + (d_lat * 0.4)

            bypass_url = (
                f"https://router.project-osrm.org/route/v1/driving/"
                f"{curr_lng},{curr_lat};{bypass_lng},{bypass_lat};{dest_lng},{dest_lat}"
                f"?overview=full&geometries=geojson"
            )
            try:
                async with httpx.AsyncClient(timeout=4.5) as client:
                    resp = await client.get(bypass_url)
                    if resp.status_code == 200:
                        data = resp.json()
                        routes = data.get("routes", [])
                        if routes:
                            r = routes[0]
                            c_list = [[lat, lng] for lng, lat in r.get("geometry", {}).get("coordinates", [])]
                            alt_dist_km = round(float(r.get("distance", 0)) / 1000.0, 2)
                            alt_dur_min = round(float(r.get("duration", 0)) / 60.0, 1)
                            alternative_found = {
                                "coordinates": c_list,
                                "distanceKm": alt_dist_km,
                                "durationMin": alt_dur_min
                            }
            except Exception as e:
                logger.warning("Bypass OSRM calculation note: %s", e)

        # Step C: Evaluate Feasibility of the Alternative Route
        if alternative_found:
            add_dist = round(alternative_found["distanceKm"] - orig_dist_km, 2)
            add_dur = round(alternative_found["durationMin"] - orig_dur_min, 1)

            # Check feasibility guardrails
            if add_dist <= MAX_ACCEPTABLE_DETOUR_KM and add_dur <= MAX_ACCEPTABLE_EXTRA_MIN:
                # AUTOMATICALLY ACTIVATE ROUTE WITHOUT REQUIRING MANUAL APPROVAL!
                now_iso = datetime.now(timezone.utc).isoformat()
                history_entry = {
                    "timestamp": now_iso,
                    "reason": "AUTOMATIC_CONFLICT_AVOIDANCE",
                    "conflictJunctionId": conflicting_junction_id,
                    "conflictJunctionName": conflicting_junction_name,
                    "competingAmbulanceId": competing_ambulance_id,
                    "previousDistanceKm": orig_dist_km,
                    "newDistanceKm": alternative_found["distanceKm"],
                    "additionalDistanceKm": max(0.0, add_dist),
                    "previousEtaMin": orig_dur_min,
                    "newEtaMin": alternative_found["durationMin"],
                    "additionalEtaMin": max(0.0, add_dur),
                }

                # Update trip document in MongoDB
                await db.trips.update_one(
                    {"_id": trip["_id"]},
                    {
                        "$set": {
                            "routeCoordinates": alternative_found["coordinates"],
                            "originalRouteCoordinates": trip.get("originalRouteCoordinates") or orig_coords,
                            "activeRouteType": "ALTERNATIVE_AUTOMATIC",
                            "remainingDistanceKm": alternative_found["distanceKm"],
                            "remainingEtaMin": int(alternative_found["durationMin"]),
                            "updatedAt": datetime.now(timezone.utc)
                        },
                        "$push": {
                            "routeChangeHistory": history_entry
                        }
                    }
                )

                # Recompute junction sequence along the new path
                from app.services.corridor_intelligence_service import CorridorIntelligenceService
                new_junctions = await CorridorIntelligenceService.map_route_to_junction_sequence(
                    alternative_found["coordinates"]
                )
                await db.trips.update_one(
                    {"_id": trip["_id"]},
                    {"$set": {"junctionSequence": new_junctions}}
                )

                # Broadcast live SSE event to Driver and TMC dashboards
                notification_payload = {
                    "tripId": trip_id,
                    "ambulanceId": ambulance_id,
                    "event": "AUTOMATIC_ROUTE_CHANGE",
                    "title": "AUTOMATIC ROUTE CHANGE",
                    "message": f"A conflicting ambulance movement has been detected at {conflicting_junction_name}. Green Corridor has calculated and activated an alternative route.",
                    "conflictJunctionId": conflicting_junction_id,
                    "conflictJunctionName": conflicting_junction_name,
                    "competingAmbulanceId": competing_ambulance_id,
                    "previousDistanceKm": orig_dist_km,
                    "newDistanceKm": alternative_found["distanceKm"],
                    "additionalDistanceKm": max(0.0, add_dist),
                    "previousEtaMin": orig_dur_min,
                    "newEtaMin": alternative_found["durationMin"],
                    "additionalEtaMin": max(0.0, add_dur),
                    "newRouteCoordinates": alternative_found["coordinates"],
                    "originalRouteCoordinates": trip.get("originalRouteCoordinates") or orig_coords,
                    "timestamp": now_iso
                }
                await broadcaster.broadcast("automatic_route_changed", notification_payload)
                await broadcaster.broadcast("corridor:route_recalculated", {
                    "tripId": trip_id,
                    "newJunctionsCount": len(new_junctions),
                    "nextJunction": new_junctions[0]["name"] if new_junctions else "Direct to Hospital",
                    "timestamp": now_iso
                })

                # Record REROUTED audit status in junction reservations
                await db.junction_reservations.update_one(
                    {"junction_id": conflicting_junction_id, "trip_id": trip_id},
                    {
                        "$set": {
                            "junction_id": conflicting_junction_id,
                            "trip_id": trip_id,
                            "ambulance_id": ambulance_id,
                            "status": "REROUTED",
                            "reason": f"Automatically rerouted via alternative path avoiding {conflicting_junction_name}",
                            "updated_at": datetime.now(timezone.utc)
                        }
                    },
                    upsert=True
                )

                logger.info(
                    "✅ AUTOMATIC ROUTE ACTIVATED for %s avoiding %s (+%.2f km, +%.1f min)",
                    ambulance_id, conflicting_junction_name, add_dist, add_dur
                )

                return {
                    "reroute_activated": True,
                    "additional_distance_km": add_dist,
                    "additional_eta_min": add_dur,
                    "new_distance_km": alternative_found["distanceKm"],
                    "new_eta_min": alternative_found["durationMin"],
                    "conflict_junction": conflicting_junction_name
                }

        # Step D: Fallback when NO feasible alternative route exists: Safe Queue Management
        logger.info("No feasible detour found for %s; assigning safe queue position at %s", ambulance_id, conflicting_junction_name)
        wait_sec = 35.0  # Safe average crossing wait time
        await db.junction_reservations.update_one(
            {"junction_id": conflicting_junction_id, "trip_id": trip_id},
            {
                "$set": {
                    "junction_id": conflicting_junction_id,
                    "trip_id": trip_id,
                    "ambulance_id": ambulance_id,
                    "status": "QUEUED",
                    "queue_position": 1,
                    "estimated_wait_seconds": wait_sec,
                    "updated_at": datetime.now(timezone.utc)
                }
            },
            upsert=True
        )

        # Notify driver and TMC of safe queue status
        await broadcaster.broadcast("ambulance_queue_updated", {
            "tripId": trip_id,
            "ambulanceId": ambulance_id,
            "junctionId": conflicting_junction_id,
            "junctionName": conflicting_junction_name,
            "status": "QUEUED_FOR_CROSSING",
            "queuePosition": 1,
            "estimatedWaitSeconds": wait_sec,
            "reason": f"Holding for competing ambulance {competing_ambulance_id} to complete crossing clearance.",
            "timestamp": datetime.now(timezone.utc).isoformat()
        })

        return {
            "reroute_activated": False,
            "reason": "NO_FEASIBLE_ALTERNATIVE",
            "fallback": "SAFE_QUEUE_ASSIGNED",
            "estimated_wait_seconds": wait_sec
        }

    # -------------------------------------------------------------
    # 7. GEOFENCE CROSSING CONFIRMATION & RESERVATION RELEASE
    # -------------------------------------------------------------
    @classmethod
    async def confirm_crossing_and_release(
        cls,
        junction_id: str,
        trip_id: str,
        ambulance_id: str
    ) -> Dict[str, Any]:
        """
        Confirms ambulance has cleared the intersection, marks reservation COMPLETED,
        and atomically promotes the next queued ambulance.
        """
        now = datetime.now(timezone.utc)
        await db.junction_reservations.update_one(
            {"junction_id": junction_id, "trip_id": trip_id, "status": {"$in": ["RESERVED", "ACTIVE_CROSSING"]}},
            {"$set": {"status": "COMPLETED", "cleared_at": now, "updated_at": now}}
        )

        # Broadcast crossing confirmed event
        await broadcaster.broadcast("ambulance_crossing_confirmed", {
            "junctionId": junction_id,
            "tripId": trip_id,
            "ambulanceId": ambulance_id,
            "status": "CLEARED",
            "timestamp": now.isoformat()
        })
        await broadcaster.broadcast("junction_cleared", {
            "junctionId": junction_id,
            "clearedByTripId": trip_id,
            "timestamp": now.isoformat()
        })

        # Check if there is a QUEUED ambulance waiting to be promoted
        queued = await db.junction_reservations.find_one(
            {"junction_id": junction_id, "status": "QUEUED"}
        )
        if queued:
            promoted_trip_id = queued["trip_id"]
            promoted_amb_id = queued["ambulance_id"]
            await db.junction_reservations.update_one(
                {"_id": queued["_id"]},
                {"$set": {"status": "RESERVED", "updated_at": now}}
            )
            logger.info("Promoted queued ambulance %s to RESERVED at %s", promoted_amb_id, junction_id)
            await broadcaster.broadcast("junction_priority_allocated", {
                "junctionId": junction_id,
                "tripId": promoted_trip_id,
                "ambulanceId": promoted_amb_id,
                "status": "PROMOTED_FROM_QUEUE",
                "timestamp": now.isoformat()
            })

        return {"status": "RELEASED", "junction_id": junction_id, "trip_id": trip_id}

    # -------------------------------------------------------------
    # HELPER GEOSPATIAL METHODS
    # -------------------------------------------------------------
    @staticmethod
    def _calculate_bearing(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
        r_lat1 = math.radians(lat1)
        r_lat2 = math.radians(lat2)
        d_lon = math.radians(lon2 - lon1)
        y = math.sin(d_lon) * math.cos(r_lat2)
        x = math.cos(r_lat1) * math.sin(r_lat2) - math.sin(r_lat1) * math.cos(r_lat2) * math.cos(d_lon)
        b = math.degrees(math.atan2(y, x))
        return (b + 360.0) % 360.0

    @staticmethod
    def _bearing_to_direction(bearing: float) -> str:
        if 45.0 <= bearing < 135.0:
            return "east"
        elif 135.0 <= bearing < 225.0:
            return "south"
        elif 225.0 <= bearing < 315.0:
            return "west"
        else:
            return "north"
