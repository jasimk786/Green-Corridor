"""
Corridor Intelligence Service for Green Corridor.
Manages:
1. Junction-aware route graph mapping.
2. 500m signal preemption with directional approach validation.
3. 7-state Signal Priority State Machine:
   NORMAL -> PREPARING -> EMERGENCY_ACTIVE -> AMBULANCE_CROSSING -> CLEARING -> RESTORING -> NORMAL
4. GPS progress clearance (detects actual boundary crossing; no fixed timers).
5. Automatic next-junction progression.
6. Multi-ambulance conflict manager (arbitrates between ambulances targeting the same junction).
7. Conditional rerouting guard (never reroute unnecessarily when waiting is safe).
8. Route deviation sequence recovery.
"""

import math
import logging
from typing import Dict, List, Optional, Any, Tuple
from datetime import datetime
from bson import ObjectId
from app.database.mongodb import db
from app.realtime.event_broadcaster import broadcaster
from app.utils.geo import calculate_distance_km, nearest_distance_to_route

logger = logging.getLogger("corridor.intelligence")

# Configurable constants (avoiding magic numbers)
DEFAULT_PREEMPTION_RADIUS_M = 500.0
CROSSING_THRESHOLD_M = 85.0
CLEARED_THRESHOLD_M = 120.0
MAX_SAFE_WAIT_SECONDS = 45.0  # Threshold beyond which rerouting may be considered


class SignalState:
    NORMAL = "NORMAL"
    PREPARING = "PREPARING"
    EMERGENCY_ACTIVE = "EMERGENCY_ACTIVE"
    AMBULANCE_CROSSING = "AMBULANCE_CROSSING"
    CLEARING = "CLEARING"
    RESTORING = "RESTORING"
    FAULT = "FAULT"


class CorridorIntelligenceService:
    # In-memory tracking of active junction states: junction_id -> state dict
    _junction_states: Dict[str, Dict[str, Any]] = {}
    # Lock for thread safety in async event loops
    _lock = None

    @classmethod
    def get_junction_state(cls, junction_id: str) -> Dict[str, Any]:
        if junction_id not in cls._junction_states:
            cls._junction_states[junction_id] = {
                "junction_id": junction_id,
                "state": SignalState.NORMAL,
                "controlling_ambulance_id": None,
                "controlling_trip_id": None,
                "approach_direction": None,
                "lights": {
                    "north": "RED",
                    "east": "RED",
                    "south": "RED",
                    "west": "RED",
                },
                "buzzer": False,
                "last_state_change": datetime.utcnow().isoformat(),
                "waiting_queue": [],  # list of trip_ids waiting
            }
        return cls._junction_states[junction_id]

    @staticmethod
    def calculate_bearing(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
        """Calculate initial compass bearing from (lat1, lon1) to (lat2, lon2) in degrees [0, 360)."""
        r_lat1 = math.radians(lat1)
        r_lat2 = math.radians(lat2)
        d_lon = math.radians(lon2 - lon1)
        y = math.sin(d_lon) * math.cos(r_lat2)
        x = math.cos(r_lat1) * math.sin(r_lat2) - math.sin(r_lat1) * math.cos(r_lat2) * math.cos(d_lon)
        b = math.degrees(math.atan2(y, x))
        return (b + 360.0) % 360.0

    @staticmethod
    def bearing_to_direction(bearing: float) -> str:
        """Convert compass bearing to standard cardinal approach direction."""
        if 45.0 <= bearing < 135.0:
            return "east"
        elif 135.0 <= bearing < 225.0:
            return "south"
        elif 225.0 <= bearing < 315.0:
            return "west"
        else:
            return "north"

    @classmethod
    async def map_route_to_junction_sequence(
        cls,
        route_coords: List[List[float]],
        include_inactive: bool = False
    ) -> List[Dict[str, Any]]:
        """
        Takes an ordered OSRM polyline [[lat, lng], ...] and determines the ordered sequence
        of configured traffic junctions along the path with their respective approach directions.
        """
        if not route_coords or len(route_coords) < 2:
            return []

        query = {} if include_inactive else {"active": True}
        all_junctions = await db.junctions.find(query).to_list(length=300)
        if not all_junctions:
            return []

        sequence = []
        tuple_route = [(c[0], c[1]) for c in route_coords]

        for junc in all_junctions:
            j_id = str(junc.get("junction_id") or junc.get("_id"))
            j_name = junc.get("name", "Intersection")
            radius_m = float(junc.get("activation_radius_m") or DEFAULT_PREEMPTION_RADIUS_M)
            radius_km = radius_m / 1000.0

            # Find junction center
            center_lat = None
            center_lng = None
            approaches = junc.get("approaches", {})

            if approaches:
                lats = [float(a["latitude"]) for a in approaches.values() if a.get("latitude") is not None]
                lngs = [float(a["longitude"]) for a in approaches.values() if a.get("longitude") is not None]
                if lats and lngs:
                    center_lat = sum(lats) / len(lats)
                    center_lng = sum(lngs) / len(lngs)

            if center_lat is None or center_lng is None:
                continue

            # Check if junction lies within activation distance of the route polyline
            dist_to_route_km = nearest_distance_to_route((center_lat, center_lng), tuple_route)
            if dist_to_route_km > radius_km:
                continue

            # Find the closest point along the route polyline to find sequence index
            min_idx = 0
            min_dist = float("inf")
            for idx, pt in enumerate(route_coords):
                d = calculate_distance_km(pt[0], pt[1], center_lat, center_lng)
                if d < min_dist:
                    min_dist = d
                    min_idx = idx

            # Determine entry direction using the route segment leading up to the junction
            prev_idx = max(0, min_idx - 2)
            approach_bearing = cls.calculate_bearing(
                route_coords[prev_idx][0], route_coords[prev_idx][1],
                center_lat, center_lng
            )
            approach_dir = cls.bearing_to_direction(approach_bearing)

            sequence.append({
                "junction_id": j_id,
                "name": j_name,
                "center": {"latitude": center_lat, "longitude": center_lng},
                "activation_radius_m": radius_m,
                "approach_direction": approach_dir,
                "route_index": min_idx,
                "status": SignalState.NORMAL,
                "cleared": False,
            })

        # Sort junctions by order of appearance along the driving route
        sequence.sort(key=lambda x: x["route_index"])
        return sequence

    @classmethod
    async def evaluate_ambulance_progress(
        cls,
        trip: Dict[str, Any],
        latitude: float,
        longitude: float,
        speed_kmh: float,
        heading: int,
    ) -> Dict[str, Any]:
        """
        Primary lifecycle evaluator called on every GPS position or hardware telemetry update.
        Manages:
        - Route sequence progress
        - 500m signal preemption
        - Signal Priority State Machine
        - GPS-based crossing and clearance detection
        - Multi-ambulance arbitration
        """
        trip_id = str(trip.get("_id") or trip.get("tripId"))
        ambulance_id = str(trip.get("ambulanceNumber") or trip.get("hardwareDeviceId") or "AMB-01")
        is_emergency = bool(trip.get("emergencyActive", True))

        # Retrieve or initialize trip junction sequence
        junction_sequence = trip.get("junctionSequence") or []
        if not junction_sequence:
            # If trip has stored route coordinates, extract sequence
            route_coords = trip.get("routeCoordinates") or []
            if route_coords:
                junction_sequence = await cls.map_route_to_junction_sequence(route_coords)
                await db.trips.update_one(
                    {"_id": trip["_id"]},
                    {"$set": {"junctionSequence": junction_sequence}}
                )

        if not junction_sequence:
            return {"status": "NO_JUNCTIONS_ON_ROUTE", "active_junction": None}

        # Identify next uncleared junction in sequence
        next_junc = None
        for j in junction_sequence:
            if not j.get("cleared", False):
                next_junc = j
                break

        if not next_junc:
            return {"status": "ALL_JUNCTIONS_CLEARED", "active_junction": None}

        j_id = next_junc["junction_id"]
        j_center = next_junc["center"]
        radius_m = float(next_junc.get("activation_radius_m") or DEFAULT_PREEMPTION_RADIUS_M)

        # Distance from ambulance to upcoming junction in meters
        dist_km = calculate_distance_km(latitude, longitude, j_center["latitude"], j_center["longitude"])
        dist_m = dist_km * 1000.0

        # Calculate live approach direction from current GPS vector towards junction
        approach_bearing = cls.calculate_bearing(latitude, longitude, j_center["latitude"], j_center["longitude"])
        live_approach_dir = cls.bearing_to_direction(approach_bearing)

        # Retrieve shared state of this junction
        j_state = cls.get_junction_state(j_id)
        current_signal_state = j_state["state"]

        # -------------------------------------------------------------
        # STEP 1: MULTI-AMBULANCE CONFLICT ARBITRATION
        # -------------------------------------------------------------
        conflict_result = await cls.arbitrate_junction_access(
            junction_id=j_id,
            trip_id=trip_id,
            ambulance_id=ambulance_id,
            distance_m=dist_m,
            speed_kmh=speed_kmh,
            is_emergency=is_emergency
        )

        has_priority = conflict_result["priority_granted"]
        is_waiting = conflict_result["is_waiting"]

        # -------------------------------------------------------------
        # STEP 2: SIGNAL PRIORITY STATE MACHINE
        # -------------------------------------------------------------
        target_dir = next_junc.get("approach_direction") or live_approach_dir

        if is_emergency and has_priority:
            # Stage A: Approaching within Preemption Radius (<= 500m)
            if dist_m <= radius_m and current_signal_state in {SignalState.NORMAL, SignalState.PREPARING}:
                from app.services.system_health_service import SystemHealthService
                await SystemHealthService.capture_previous_signal_state(j_id, j_state.get("lights", {}))
                await cls._transition_junction_state(
                    junction_id=j_id,
                    new_state=SignalState.EMERGENCY_ACTIVE,
                    trip_id=trip_id,
                    ambulance_id=ambulance_id,
                    approach_dir=target_dir
                )
                current_signal_state = SignalState.EMERGENCY_ACTIVE
                await SystemHealthService.record_trip_timeline(
                    trip_id=trip_id,
                    event_name="PREEMPTION_ACTIVE",
                    severity="INFO",
                    description=f"Green Corridor priority active at {next_junc['name']} ({target_dir.upper()} approach)",
                    metadata={"junction_id": j_id, "distance_m": round(dist_m, 1)}
                )

            # Stage B: Ambulance Crossing (<= 85m from junction center)
            elif dist_m <= CROSSING_THRESHOLD_M and current_signal_state == SignalState.EMERGENCY_ACTIVE:
                from app.services.system_health_service import SystemHealthService
                await cls._transition_junction_state(
                    junction_id=j_id,
                    new_state=SignalState.AMBULANCE_CROSSING,
                    trip_id=trip_id,
                    ambulance_id=ambulance_id,
                    approach_dir=target_dir
                )
                current_signal_state = SignalState.AMBULANCE_CROSSING
                await SystemHealthService.record_trip_timeline(
                    trip_id=trip_id,
                    event_name="AMBULANCE_CROSSING",
                    severity="INFO",
                    description=f"Ambulance is crossing junction {next_junc['name']}",
                    metadata={"junction_id": j_id, "distance_m": round(dist_m, 1)}
                )

            # Stage C: GPS-Based Clearance (Vehicle crossed and moved > 120m past junction)
            elif (
                current_signal_state in {SignalState.AMBULANCE_CROSSING, SignalState.EMERGENCY_ACTIVE}
                and dist_m > CLEARED_THRESHOLD_M
                and cls._is_moving_away(latitude, longitude, j_center["latitude"], j_center["longitude"], heading)
            ):
                # Transition to CLEARING -> RESTORING -> NORMAL
                await cls._transition_junction_state(
                    junction_id=j_id,
                    new_state=SignalState.CLEARING,
                    trip_id=trip_id,
                    ambulance_id=ambulance_id,
                    approach_dir=target_dir
                )
                await cls._transition_junction_state(
                    junction_id=j_id,
                    new_state=SignalState.RESTORING,
                    trip_id=trip_id,
                    ambulance_id=ambulance_id,
                    approach_dir=target_dir
                )
                await cls._transition_junction_state(
                    junction_id=j_id,
                    new_state=SignalState.NORMAL,
                    trip_id=trip_id,
                    ambulance_id=ambulance_id,
                    approach_dir=target_dir
                )

                # Mark this junction cleared in the trip's sequence
                next_junc["cleared"] = True
                await db.trips.update_one(
                    {"_id": trip["_id"]},
                    {"$set": {"junctionSequence": junction_sequence}}
                )

                # Broadcast clearance event
                await broadcaster.broadcast("corridor:junction_cleared", {
                    "tripId": trip_id,
                    "ambulanceId": ambulance_id,
                    "clearedJunctionId": j_id,
                    "clearedJunctionName": next_junc["name"],
                    "timestamp": datetime.utcnow().isoformat()
                })

                # Verify signal restoration with System Health Service
                from app.services.system_health_service import SystemHealthService
                await SystemHealthService.verify_signal_restoration(
                    junction_id=j_id,
                    ambulance_id=ambulance_id,
                    trip_id=trip_id,
                    actual_state=j_state["state"],
                    actual_lights=j_state["lights"],
                    expected_state="NORMAL"
                )
                await SystemHealthService.record_trip_timeline(
                    trip_id=trip_id,
                    event_name="JUNCTION_CLEARED",
                    severity="INFO",
                    description=f"Ambulance cleared {next_junc['name']}. Normal traffic signal verified restored.",
                    metadata={"junction_id": j_id, "cleared_at": datetime.utcnow().isoformat()}
                )

                # Promote next waiting ambulance if any and release atomic reservation
                from app.services.multi_ambulance_coordination_service import MultiAmbulanceCoordinationService
                await MultiAmbulanceCoordinationService.confirm_crossing_and_release(j_id, trip_id, ambulance_id)
                await cls._release_junction(j_id, trip_id)

        # Update and save trip active junction metadata
        progress_info = {
            "tripId": trip_id,
            "ambulanceId": ambulance_id,
            "currentJunctionId": j_id,
            "currentJunctionName": next_junc["name"],
            "distanceToNextJunctionM": round(dist_m, 1),
            "preemptionThresholdM": radius_m,
            "approachDirection": target_dir.upper(),
            "signalState": j_state["state"],
            "signalLights": j_state["lights"],
            "buzzerActive": j_state["buzzer"],
            "priorityStatus": "PRIORITY_ACTIVE" if has_priority and dist_m <= radius_m else ("WAITING" if is_waiting else "NORMAL"),
            "conflictStatus": conflict_result.get("conflict_status", "NONE"),
            "isRerouteRecommended": conflict_result.get("reroute_recommended", False),
            "remainingJunctionsCount": sum(1 for j in junction_sequence if not j.get("cleared", False)),
        }

        # Trigger proactive predictive multi-ambulance coordination scan
        try:
            import asyncio
            from app.services.multi_ambulance_coordination_service import MultiAmbulanceCoordinationService
            asyncio.create_task(MultiAmbulanceCoordinationService.evaluate_and_coordinate_all_active_trips(trigger_trip_id=trip_id))
        except Exception as ex:
            logger.debug("Multi-ambulance coordination background trigger note: %s", ex)

        # Broadcast real-time priority state update to driver and TMC dashboards
        await broadcaster.broadcast("corridor:priority_updated", progress_info, target_trip_id=trip_id)

        return progress_info

    @staticmethod
    def _is_moving_away(amb_lat: float, amb_lng: float, j_lat: float, j_lng: float, heading: int) -> bool:
        """
        Checks whether the ambulance direction vector is pointing away from the junction,
        confirming that it has physically driven through and cleared the intersection.
        """
        # Vector from junction to ambulance
        d_lat = amb_lat - j_lat
        d_lng = amb_lng - j_lng

        # Heading unit vector (0 = North, 90 = East, 180 = South, 270 = West)
        h_rad = math.radians(heading)
        v_lat = math.cos(h_rad)
        v_lng = math.sin(h_rad)

        # Dot product > 0 means moving in the same direction away from junction center
        dot = (d_lat * v_lat) + (d_lng * v_lng)
        return dot > 0

    @classmethod
    async def _transition_junction_state(
        cls,
        junction_id: str,
        new_state: str,
        trip_id: str,
        ambulance_id: str,
        approach_dir: str
    ):
        """Execute atomic state change in the 7-state Signal Priority State Machine."""
        state_entry = cls.get_junction_state(junction_id)
        state_entry["state"] = new_state
        state_entry["controlling_trip_id"] = trip_id
        state_entry["controlling_ambulance_id"] = ambulance_id
        state_entry["approach_direction"] = approach_dir
        state_entry["last_state_change"] = datetime.utcnow().isoformat()

        # Update directional signal lights
        clean_dir = approach_dir.lower()
        if new_state in {SignalState.EMERGENCY_ACTIVE, SignalState.AMBULANCE_CROSSING}:
            # Ambulance approach -> GREEN + BLUE; All other approaches -> RED
            lights = {
                "north": "GREEN_BLUE" if clean_dir == "north" else "RED",
                "east": "GREEN_BLUE" if clean_dir == "east" else "RED",
                "south": "GREEN_BLUE" if clean_dir == "south" else "RED",
                "west": "GREEN_BLUE" if clean_dir == "west" else "RED",
            }
            state_entry["lights"] = lights
            state_entry["buzzer"] = True
        elif new_state in {SignalState.PREPARING, SignalState.CLEARING, SignalState.RESTORING}:
            lights = {d: "YELLOW" if d == clean_dir else "RED" for d in ["north", "east", "south", "west"]}
            state_entry["lights"] = lights
            state_entry["buzzer"] = False
        else:
            # NORMAL standard cycling
            state_entry["lights"] = {"north": "NORMAL", "east": "NORMAL", "south": "NORMAL", "west": "NORMAL"}
            state_entry["buzzer"] = False
            state_entry["controlling_trip_id"] = None
            state_entry["controlling_ambulance_id"] = None

        logger.info(
            "Junction %s transitioned to %s for Ambulance %s (Approach %s)",
            junction_id, new_state, ambulance_id, approach_dir
        )

        # Record signal event in database for auditing
        await db.signal_events.insert_one({
            "junctionId": junction_id,
            "state": new_state,
            "tripId": trip_id,
            "ambulanceId": ambulance_id,
            "approach": approach_dir,
            "lights": state_entry["lights"],
            "buzzer": state_entry["buzzer"],
            "timestamp": datetime.utcnow()
        })

    @classmethod
    async def arbitrate_junction_access(
        cls,
        junction_id: str,
        trip_id: str,
        ambulance_id: str,
        distance_m: float,
        speed_kmh: float,
        is_emergency: bool
    ) -> Dict[str, Any]:
        """
        Multi-Ambulance Conflict Manager:
        Evaluates whether an intersection conflict exists between 2 or more emergency ambulances.
        Rules:
        - If junction is idle, grant priority.
        - If junction is already controlled by another ambulance:
          * Calculate ETA of both vehicles.
          * If current controller has lower ETA or is already crossing, this vehicle WAITS.
          * DO NOT REROUTE UNNECESSARILY: Only recommend rerouting if wait time exceeds MAX_SAFE_WAIT_SECONDS.
        """
        state_entry = cls.get_junction_state(junction_id)
        current_trip = state_entry["controlling_trip_id"]

        # Check atomic MongoDB reservations
        active_res = await db.junction_reservations.find_one({
            "junction_id": junction_id,
            "status": {"$in": ["RESERVED", "ACTIVE_CROSSING"]}
        })
        if active_res:
            res_trip = str(active_res.get("trip_id"))
            if res_trip and res_trip != trip_id:
                state_entry["controlling_trip_id"] = res_trip
                state_entry["controlling_ambulance_id"] = active_res.get("ambulance_id")
                current_trip = res_trip
            elif res_trip == trip_id:
                state_entry["controlling_trip_id"] = trip_id
                state_entry["controlling_ambulance_id"] = ambulance_id
                return {
                    "priority_granted": True,
                    "is_waiting": False,
                    "conflict_status": "NONE",
                    "reroute_recommended": False
                }

        # Case 1: No other ambulance is using this junction
        if not current_trip or current_trip == trip_id:
            state_entry["controlling_trip_id"] = trip_id
            state_entry["controlling_ambulance_id"] = ambulance_id
            return {
                "priority_granted": True,
                "is_waiting": False,
                "conflict_status": "NONE",
                "reroute_recommended": False
            }

        # Case 2: Another ambulance is currently controlling this junction
        eff_speed = max(20.0, speed_kmh)  # min 20 km/h assumption
        this_eta_sec = (distance_m / (eff_speed * (1000.0 / 3600.0)))

        # Add this ambulance to waiting queue if not present
        if trip_id not in state_entry["waiting_queue"]:
            state_entry["waiting_queue"].append(trip_id)

        # Evaluate if waiting delay is acceptable or if rerouting is genuinely warranted
        should_reroute = (this_eta_sec > MAX_SAFE_WAIT_SECONDS) and (state_entry["state"] == SignalState.AMBULANCE_CROSSING)

        logger.warning(
            "Conflict at junction %s: AMB %s waiting behind active AMB %s (ETA: %.1fs)",
            junction_id, ambulance_id, state_entry["controlling_ambulance_id"], this_eta_sec
        )

        # Notify dashboards of conflict
        await broadcaster.broadcast("corridor:conflict_detected", {
            "junctionId": junction_id,
            "controllingAmbulanceId": state_entry["controlling_ambulance_id"],
            "waitingAmbulanceId": ambulance_id,
            "waitingTripId": trip_id,
            "estimatedWaitSec": int(this_eta_sec),
            "rerouteRecommended": should_reroute,
            "timestamp": datetime.utcnow().isoformat()
        })

        return {
            "priority_granted": False,
            "is_waiting": True,
            "conflict_status": "WAITING_BEHIND_EMERGENCY",
            "estimated_wait_sec": int(this_eta_sec),
            "reroute_recommended": should_reroute
        }

    @classmethod
    async def _release_junction(cls, junction_id: str, released_by_trip_id: str):
        """Release junction lock and grant access to next waiting ambulance in queue."""
        state_entry = cls.get_junction_state(junction_id)
        if state_entry["controlling_trip_id"] == released_by_trip_id:
            state_entry["controlling_trip_id"] = None
            state_entry["controlling_ambulance_id"] = None

        if state_entry["waiting_queue"]:
            next_trip_id = state_entry["waiting_queue"].pop(0)
            state_entry["controlling_trip_id"] = next_trip_id
            logger.info("Promoted waiting trip %s to controller of junction %s", next_trip_id, junction_id)

    @classmethod
    async def handle_route_deviation(
        cls,
        trip_id: str,
        new_route_coords: List[List[float]]
    ) -> List[Dict[str, Any]]:
        """
        Handles ambulance route deviation:
        - Releases any previously preempted signals no longer on the route.
        - Calculates the fresh upcoming junction sequence along the new path.
        """
        # Find trip
        trip = await db.trips.find_one({"_id": ObjectId(trip_id)})
        if not trip:
            return []

        # Release any active junctions
        old_sequence = trip.get("junctionSequence") or []
        for j in old_sequence:
            j_id = j.get("junction_id")
            if j_id in cls._junction_states and cls._junction_states[j_id]["controlling_trip_id"] == trip_id:
                await cls._transition_junction_state(
                    junction_id=j_id,
                    new_state=SignalState.NORMAL,
                    trip_id=trip_id,
                    ambulance_id=trip.get("ambulanceNumber", "AMB"),
                    approach_dir=j.get("approach_direction", "north")
                )

        # Re-compute new sequence
        new_sequence = await cls.map_route_to_junction_sequence(new_route_coords)
        await db.trips.update_one(
            {"_id": ObjectId(trip_id)},
            {"$set": {
                "junctionSequence": new_sequence,
                "routeCoordinates": new_route_coords,
                "updatedAt": datetime.utcnow()
            }}
        )

        await broadcaster.broadcast("corridor:route_recalculated", {
            "tripId": trip_id,
            "newJunctionsCount": len(new_sequence),
            "nextJunction": new_sequence[0]["name"] if new_sequence else "Direct to Hospital",
            "timestamp": datetime.utcnow().isoformat()
        })

        return new_sequence

