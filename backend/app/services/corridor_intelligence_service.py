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

import asyncio
import math
import logging
import time
from typing import Dict, List, Optional, Any, Tuple
from datetime import datetime, timezone
from bson import ObjectId
from app.database.mongodb import db
from app.realtime.event_broadcaster import broadcaster
from app.utils.geo import calculate_distance_km, nearest_distance_to_route

logger = logging.getLogger("corridor.intelligence")

# Configurable constants (avoiding magic numbers)
DEFAULT_PREEMPTION_RADIUS_M = 500.0
WAITING_ZONE_RADIUS_M = 650.0
CROSSING_THRESHOLD_M = 85.0
CLEARED_THRESHOLD_M = 120.0
MAX_SAFE_WAIT_SECONDS = 45.0  # Threshold beyond which rerouting may be considered
GPS_STALE_TIMEOUT_SEC = 45.0  # Auto-evict from FIFO queue if no GPS/telemetry update received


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
    # Per-junction async concurrency locks: junction_id -> asyncio.Lock
    _junction_locks: Dict[str, asyncio.Lock] = {}
    GPS_STALE_TIMEOUT_SEC: float = GPS_STALE_TIMEOUT_SEC

    @classmethod
    def _get_junction_lock(cls, junction_id: str) -> asyncio.Lock:
        lock = cls._junction_locks.get(junction_id)
        if lock is None:
            lock = asyncio.Lock()
            cls._junction_locks[junction_id] = lock
        return lock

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
                "waiting_queue": [],  # Strictly ordered FIFO list of trip_ids
                "fifo_entries": {},   # trip_id -> FIFO registration metadata
            }
        elif "fifo_entries" not in cls._junction_states[junction_id]:
            cls._junction_states[junction_id]["fifo_entries"] = {}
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

            # Find junction center (explicit latitude/longitude or fallback to approaches average)
            center_lat = junc.get("latitude")
            center_lng = junc.get("longitude")
            if center_lat is not None and center_lng is not None:
                center_lat = float(center_lat)
                center_lng = float(center_lng)
            else:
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
        target_dir = next_junc.get("approach_direction") or live_approach_dir
        waiting_zone_m = max(radius_m, WAITING_ZONE_RADIUS_M)
        in_fifo_already = (
            j_state.get("controlling_trip_id") == trip_id
            or trip_id in j_state.get("waiting_queue", [])
        )

        # -------------------------------------------------------------
        # STEP 1: PER-JUNCTION FIFO WAITING-ZONE REGISTRATION & ARBITRATION
        # Only admit ambulance into junction FIFO queue when it physically
        # reaches the defined waiting zone (or is already registered).
        # -------------------------------------------------------------
        if dist_m <= waiting_zone_m or in_fifo_already:
            conflict_result = await cls.arbitrate_junction_access(
                junction_id=j_id,
                trip_id=trip_id,
                ambulance_id=ambulance_id,
                distance_m=dist_m,
                speed_kmh=speed_kmh,
                is_emergency=is_emergency,
                approach_direction=target_dir,
                destination=trip.get("hospitalName"),
            )
        else:
            conflict_result = {
                "priority_granted": False,
                "is_waiting": False,
                "conflict_status": "OUTSIDE_WAITING_ZONE",
                "reroute_recommended": False,
                "queue_position": None,
                "queue_length": len(j_state.get("waiting_queue", [])) + (1 if j_state.get("controlling_trip_id") else 0),
            }

        has_priority = conflict_result["priority_granted"]
        is_waiting = conflict_result["is_waiting"]
        # Refresh signal state in case Step 1 evicted a stale controller or promoted FIFO
        current_signal_state = j_state["state"]

        # -------------------------------------------------------------
        # STEP 2: SIGNAL PRIORITY STATE MACHINE (FIFO #1 ONLY)
        # Conflicting approaches strictly remain RED while FIFO #1 passes.
        # -------------------------------------------------------------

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
                # Transition to CLEARING -> RESTORING, then release FIFO lock (which transitions to EMERGENCY_ACTIVE for FIFO #2 or NORMAL if queue empty)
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

                # Mark this junction cleared in the trip's sequence
                next_junc["cleared"] = True
                await db.trips.update_one(
                    {"_id": trip["_id"]},
                    {"$set": {"junctionSequence": junction_sequence}}
                )

                # Release atomic reservation and atomically promote next FIFO ambulance
                from app.services.multi_ambulance_coordination_service import MultiAmbulanceCoordinationService
                await MultiAmbulanceCoordinationService.confirm_crossing_and_release(j_id, trip_id, ambulance_id)
                promoted_next_id = await cls._release_junction(j_id, trip_id)

                # Broadcast clearance event
                await broadcaster.broadcast("corridor:junction_cleared", {
                    "tripId": trip_id,
                    "ambulanceId": ambulance_id,
                    "clearedJunctionId": j_id,
                    "clearedJunctionName": next_junc["name"],
                    "promotedTripId": promoted_next_id,
                    "timestamp": datetime.utcnow().isoformat()
                })

                # Verify signal restoration with System Health Service when queue emptied
                from app.services.system_health_service import SystemHealthService
                if not promoted_next_id:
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
                    description=f"Ambulance cleared {next_junc['name']}. Signal handed off cleanly.",
                    metadata={"junction_id": j_id, "promoted_trip_id": promoted_next_id, "cleared_at": datetime.utcnow().isoformat()}
                )

        # Update and save trip active junction metadata
        progress_info = {
            "tripId": trip_id,
            "ambulanceId": ambulance_id,
            "currentJunctionId": j_id,
            "currentJunctionName": next_junc["name"],
            "distanceToNextJunctionM": round(dist_m, 1),
            "preemptionThresholdM": radius_m,
            "waitingZoneThresholdM": waiting_zone_m,
            "approachDirection": target_dir.upper(),
            "signalState": j_state["state"],
            "signalLights": j_state["lights"],
            "buzzerActive": j_state["buzzer"],
            "priorityStatus": "PRIORITY_ACTIVE" if has_priority and dist_m <= radius_m else ("WAITING" if is_waiting else "NORMAL"),
            "queuePosition": conflict_result.get("queue_position"),
            "queueLength": conflict_result.get("queue_length"),
            "conflictStatus": conflict_result.get("conflict_status", "NONE"),
            "isRerouteRecommended": conflict_result.get("reroute_recommended", False),
            "remainingJunctionsCount": sum(1 for j in junction_sequence if not j.get("cleared", False)),
        }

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
    async def _sync_fifo_reservation(
        cls,
        junction_id: str,
        entry: Dict[str, Any],
        status_str: str,
        queue_position: int,
    ) -> None:
        """Persist FIFO queue entry into db.junction_reservations safely."""
        try:
            now = datetime.now(timezone.utc)
            await db.junction_reservations.update_one(
                {"junction_id": junction_id, "trip_id": entry["trip_id"]},
                {
                    "$set": {
                        "junction_id": junction_id,
                        "trip_id": entry["trip_id"],
                        "ambulance_id": entry.get("ambulance_id"),
                        "approach_direction": entry.get("approach_direction"),
                        "destination": entry.get("destination"),
                        "arrival_timestamp": entry.get("arrival_timestamp"),
                        "arrival_iso": entry.get("arrival_iso"),
                        "queue_position": queue_position,
                        "status": status_str,
                        "updated_at": now,
                    },
                    "$setOnInsert": {"created_at": now},
                },
                upsert=True,
            )
        except Exception as exc:
            logger.debug("FIFO reservation DB sync skipped for %s/%s: %s", junction_id, entry.get("trip_id"), exc)

    @classmethod
    async def _is_trip_still_active(cls, trip_id: str) -> bool:
        """Check whether trip is cancelled/completed if valid ObjectId exists in db.trips."""
        if not ObjectId.is_valid(str(trip_id)):
            return True  # Unit tests often use string IDs without DB trip docs
        try:
            doc = await db.trips.find_one({"_id": ObjectId(trip_id)})
            if isinstance(doc, dict) and doc.get("status") not in {None, "ACTIVE"}:
                return False
        except Exception:
            pass
        return True

    @classmethod
    async def _broadcast_fifo_queue_state(cls, junction_id: str) -> None:
        state_entry = cls.get_junction_state(junction_id)
        try:
            await broadcaster.broadcast("junction:fifo_queue_updated", {
                "junctionId": junction_id,
                "controllingTripId": state_entry.get("controlling_trip_id"),
                "controllingAmbulanceId": state_entry.get("controlling_ambulance_id"),
                "approachDirection": state_entry.get("approach_direction"),
                "signalState": state_entry.get("state"),
                "lights": state_entry.get("lights"),
                "queue": cls._build_ordered_queue_snapshot(state_entry),
                "timestamp": datetime.now(timezone.utc).isoformat(),
            })
        except Exception:
            pass

    @staticmethod
    def _build_ordered_queue_snapshot(state_entry: Dict[str, Any]) -> List[Dict[str, Any]]:
        fifo = state_entry.get("fifo_entries") or {}
        ordered: List[Dict[str, Any]] = []
        ctrl_id = state_entry.get("controlling_trip_id")
        if ctrl_id:
            meta = fifo.get(ctrl_id) or {}
            ordered.append({
                "queue_position": 1,
                "trip_id": ctrl_id,
                "ambulance_id": state_entry.get("controlling_ambulance_id") or meta.get("ambulance_id"),
                "arrival_timestamp": meta.get("arrival_timestamp"),
                "arrival_iso": meta.get("arrival_iso"),
                "approach_direction": meta.get("approach_direction") or state_entry.get("approach_direction"),
                "destination": meta.get("destination"),
                "status": "CONTROLLING",
            })
        for idx, tid in enumerate(state_entry.get("waiting_queue") or [], start=2):
            meta = fifo.get(tid) or {}
            ordered.append({
                "queue_position": idx,
                "trip_id": tid,
                "ambulance_id": meta.get("ambulance_id"),
                "arrival_timestamp": meta.get("arrival_timestamp"),
                "arrival_iso": meta.get("arrival_iso"),
                "approach_direction": meta.get("approach_direction"),
                "destination": meta.get("destination"),
                "status": "QUEUED",
            })
        return ordered

    @classmethod
    async def _evict_stale_or_cancelled_unlocked(cls, junction_id: str) -> None:
        """Remove cancelled or GPS-lost entries inside junction lock so FIFO queues never deadlock."""
        state_entry = cls.get_junction_state(junction_id)
        fifo = state_entry.setdefault("fifo_entries", {})
        now_mono = time.time()

        # Drop stale/cancelled waiting entries first
        surviving_waiters: List[str] = []
        for tid in list(state_entry.get("waiting_queue") or []):
            meta = fifo.get(tid) or {}
            last_seen = float(meta.get("last_seen_at") or now_mono)
            gps_lost = (now_mono - last_seen) > cls.GPS_STALE_TIMEOUT_SEC
            is_active = await cls._is_trip_still_active(tid)
            if gps_lost or not is_active:
                fifo.pop(tid, None)
                try:
                    await db.junction_reservations.update_one(
                        {"junction_id": junction_id, "trip_id": tid},
                        {"$set": {"status": "EVICTED_GPS_LOST" if gps_lost else "CANCELLED", "updated_at": datetime.now(timezone.utc)}},
                    )
                except Exception:
                    pass
                logger.warning("Evicted %s from junction %s FIFO queue (%s)", tid, junction_id, "GPS_LOST" if gps_lost else "TRIP_ENDED")
            else:
                surviving_waiters.append(tid)
        state_entry["waiting_queue"] = surviving_waiters

        # Check active controller for cancellation or GPS loss
        ctrl_id = state_entry.get("controlling_trip_id")
        if ctrl_id:
            ctrl_meta = fifo.get(ctrl_id) or {}
            last_seen = float(ctrl_meta.get("last_seen_at") or now_mono)
            gps_lost = (now_mono - last_seen) > cls.GPS_STALE_TIMEOUT_SEC
            is_active = await cls._is_trip_still_active(ctrl_id)
            if gps_lost or not is_active:
                logger.warning("Active controller %s evicted at junction %s (%s)", ctrl_id, junction_id, "GPS_LOST" if gps_lost else "TRIP_ENDED")
                await cls._release_junction_unlocked(junction_id, ctrl_id, reason="EVICTED_GPS_LOST" if gps_lost else "CANCELLED")

    @classmethod
    async def arbitrate_junction_access(
        cls,
        junction_id: str,
        trip_id: str,
        ambulance_id: str,
        distance_m: float,
        speed_kmh: float,
        is_emergency: bool,
        approach_direction: Optional[str] = None,
        destination: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Concurrency-Safe Per-Junction FIFO Queue Coordinator:
        - Acquires per-junction asyncio.Lock.
        - Evicts stale/GPS-lost or cancelled entries before arbitrating.
        - Registers each ambulance once with exact arrival timestamp (prevents duplicate entries).
        - Grants priority (GREEN + BLUE) strictly to FIFO #1; queues later arrivals in FIFO order.
        - Never cancels routes or grants simultaneous GREEN on conflicting directions.
        """
        async with cls._get_junction_lock(junction_id):
            await cls._evict_stale_or_cancelled_unlocked(junction_id)

            state_entry = cls.get_junction_state(junction_id)
            fifo = state_entry.setdefault("fifo_entries", {})
            now_mono = time.time()
            now_iso = datetime.now(timezone.utc).isoformat()

            # Preserve existing arrival timestamp if already registered in FIFO
            if trip_id not in fifo:
                fifo[trip_id] = {
                    "trip_id": trip_id,
                    "ambulance_id": ambulance_id,
                    "arrival_timestamp": now_mono,
                    "arrival_iso": now_iso,
                    "approach_direction": (approach_direction or "north").lower(),
                    "destination": destination,
                    "distance_m": round(distance_m, 1),
                    "last_seen_at": now_mono,
                    "status": "QUEUED",
                }
            else:
                fifo[trip_id]["last_seen_at"] = now_mono
                fifo[trip_id]["distance_m"] = round(distance_m, 1)
                fifo[trip_id]["ambulance_id"] = ambulance_id
                if approach_direction:
                    fifo[trip_id]["approach_direction"] = approach_direction.lower()
                if destination:
                    fifo[trip_id]["destination"] = destination

            current_trip = state_entry.get("controlling_trip_id")

            # Sync atomic MongoDB reservations only when DB already has a fresh external holder
            try:
                active_res = await db.junction_reservations.find_one({
                    "junction_id": junction_id,
                    "status": {"$in": ["RESERVED", "ACTIVE_CROSSING"]}
                })
                if isinstance(active_res, dict) and active_res.get("trip_id"):
                    res_trip = str(active_res.get("trip_id"))
                    res_ts = active_res.get("updated_at") or active_res.get("created_at")
                    res_is_stale = False
                    if isinstance(res_ts, datetime):
                        res_utc = res_ts if res_ts.tzinfo else res_ts.replace(tzinfo=timezone.utc)
                        res_is_stale = (datetime.now(timezone.utc) - res_utc).total_seconds() > (cls.GPS_STALE_TIMEOUT_SEC * 2.0)

                    if res_is_stale:
                        await db.junction_reservations.update_one(
                            {"junction_id": junction_id, "trip_id": res_trip},
                            {"$set": {"status": "EXPIRED_STALE", "updated_at": datetime.now(timezone.utc)}},
                        )
                    elif ((res_trip in fifo) or ObjectId.is_valid(res_trip)) and ((res_trip != current_trip and res_trip in fifo) or (not current_trip and res_trip != trip_id)):
                        if await cls._is_trip_still_active(res_trip):
                            current_trip = res_trip
                            state_entry["controlling_trip_id"] = res_trip
                            state_entry["controlling_ambulance_id"] = active_res.get("ambulance_id")
            except Exception:
                pass

            # Case 1: Junction idle OR this ambulance is already FIFO #1
            if not current_trip or current_trip == trip_id:
                if trip_id in state_entry["waiting_queue"]:
                    state_entry["waiting_queue"].remove(trip_id)
                state_entry["controlling_trip_id"] = trip_id
                state_entry["controlling_ambulance_id"] = ambulance_id
                if approach_direction:
                    state_entry["approach_direction"] = approach_direction.lower()
                fifo[trip_id]["status"] = "CONTROLLING"
                await cls._sync_fifo_reservation(junction_id, fifo[trip_id], "RESERVED", 1)
                return {
                    "priority_granted": True,
                    "is_waiting": False,
                    "conflict_status": "NONE",
                    "reroute_recommended": False,
                    "queue_position": 1,
                    "queue_length": 1 + len(state_entry["waiting_queue"]),
                    "arrival_timestamp": fifo[trip_id]["arrival_timestamp"],
                }

            # Case 2: FIFO #1 is crossing/holding lock -> queue at tail without duplicates
            if trip_id not in state_entry["waiting_queue"]:
                state_entry["waiting_queue"].append(trip_id)
            fifo[trip_id]["status"] = "QUEUED"
            queue_pos = state_entry["waiting_queue"].index(trip_id) + 2
            await cls._sync_fifo_reservation(junction_id, fifo[trip_id], "QUEUED", queue_pos)

            eff_speed = max(20.0, speed_kmh)
            this_eta_sec = distance_m / (eff_speed * (1000.0 / 3600.0))
            should_reroute = (this_eta_sec > MAX_SAFE_WAIT_SECONDS) and (state_entry["state"] == SignalState.AMBULANCE_CROSSING)

            logger.warning(
                "FIFO Queue at junction %s: AMB %s queued at #%d behind active AMB %s",
                junction_id, ambulance_id, queue_pos, state_entry.get("controlling_ambulance_id"),
            )

            try:
                await broadcaster.broadcast("corridor:conflict_detected", {
                    "junctionId": junction_id,
                    "controllingAmbulanceId": state_entry.get("controlling_ambulance_id"),
                    "controllingTripId": current_trip,
                    "waitingAmbulanceId": ambulance_id,
                    "waitingTripId": trip_id,
                    "queuePosition": queue_pos,
                    "estimatedWaitSec": int(this_eta_sec),
                    "rerouteRecommended": should_reroute,
                    "timestamp": datetime.utcnow().isoformat(),
                })
            except Exception:
                pass
            await cls._broadcast_fifo_queue_state(junction_id)

            return {
                "priority_granted": False,
                "is_waiting": True,
                "conflict_status": "WAITING_BEHIND_EMERGENCY",
                "estimated_wait_sec": int(this_eta_sec),
                "reroute_recommended": should_reroute,
                "queue_position": queue_pos,
                "queue_length": 1 + len(state_entry["waiting_queue"]),
                "arrival_timestamp": fifo[trip_id]["arrival_timestamp"],
            }

    @classmethod
    async def _release_junction_unlocked(
        cls,
        junction_id: str,
        released_by_trip_id: str,
        reason: str = "CLEARED",
    ) -> Optional[str]:
        """Must be called while holding _get_junction_lock(junction_id)."""
        state_entry = cls.get_junction_state(junction_id)
        fifo = state_entry.setdefault("fifo_entries", {})
        ctrl_id = state_entry.get("controlling_trip_id")

        # Mark releasing trip in DB & remove from queue cleanly
        fifo.pop(released_by_trip_id, None)
        if released_by_trip_id in state_entry["waiting_queue"]:
            state_entry["waiting_queue"].remove(released_by_trip_id)
        try:
            now = datetime.now(timezone.utc)
            await db.junction_reservations.update_one(
                {"junction_id": junction_id, "trip_id": released_by_trip_id},
                {"$set": {"status": reason, "cleared_at": now, "updated_at": now}},
            )
        except Exception:
            pass

        # If a queued trip (not controller) was removed, simply re-index & broadcast
        if ctrl_id != released_by_trip_id:
            for idx, q_tid in enumerate(state_entry["waiting_queue"], start=2):
                if q_tid in fifo:
                    await cls._sync_fifo_reservation(junction_id, fifo[q_tid], "QUEUED", idx)
            await cls._broadcast_fifo_queue_state(junction_id)
            return ctrl_id

        # Controller cleared/cancelled -> restore normal briefly, then promote next healthy FIFO waiter
        prev_amb = state_entry.get("controlling_ambulance_id") or "AMB"
        prev_dir = state_entry.get("approach_direction") or "north"
        state_entry["controlling_trip_id"] = None
        state_entry["controlling_ambulance_id"] = None
        state_entry["approach_direction"] = None

        promoted_trip_id: Optional[str] = None
        while state_entry["waiting_queue"]:
            candidate_tid = state_entry["waiting_queue"].pop(0)
            if not await cls._is_trip_still_active(candidate_tid):
                fifo.pop(candidate_tid, None)
                continue
            cand_meta = fifo.get(candidate_tid) or {}
            cand_amb = cand_meta.get("ambulance_id") or state_entry.get("controlling_ambulance_id")
            cand_dir = (cand_meta.get("approach_direction") or "north").lower()

            state_entry["controlling_trip_id"] = candidate_tid
            state_entry["controlling_ambulance_id"] = cand_amb
            state_entry["approach_direction"] = cand_dir
            if candidate_tid in fifo:
                fifo[candidate_tid]["status"] = "CONTROLLING"
                await cls._sync_fifo_reservation(junction_id, fifo[candidate_tid], "RESERVED", 1)

            # Re-index remaining waiters
            for idx, q_tid in enumerate(state_entry["waiting_queue"], start=2):
                if q_tid in fifo:
                    await cls._sync_fifo_reservation(junction_id, fifo[q_tid], "QUEUED", idx)

            # Immediately transition lights to GREEN+BLUE ONLY for promoted FIFO ambulance!
            try:
                await cls._transition_junction_state(
                    junction_id=junction_id,
                    new_state=SignalState.EMERGENCY_ACTIVE,
                    trip_id=candidate_tid,
                    ambulance_id=str(cand_amb or "AMB"),
                    approach_dir=cand_dir,
                )
            except Exception:
                pass
            promoted_trip_id = candidate_tid
            logger.info("FIFO promoted trip %s (%s approach) at junction %s", candidate_tid, cand_dir, junction_id)
            break

        if not promoted_trip_id:
            try:
                await cls._transition_junction_state(
                    junction_id=junction_id,
                    new_state=SignalState.NORMAL,
                    trip_id=released_by_trip_id,
                    ambulance_id=str(prev_amb),
                    approach_dir=prev_dir,
                )
            except Exception:
                pass

        await cls._broadcast_fifo_queue_state(junction_id)
        return promoted_trip_id

    @classmethod
    async def _release_junction(cls, junction_id: str, released_by_trip_id: str) -> Optional[str]:
        """Release junction lock and promote next waiting ambulance in strict FIFO order."""
        async with cls._get_junction_lock(junction_id):
            return await cls._release_junction_unlocked(junction_id, released_by_trip_id, reason="CLEARED")

    @classmethod
    async def release_trip_from_all_queues(cls, trip_id: str, reason: str = "CANCELLED") -> None:
        """
        Safely remove a cancelled, completed, or rerouted trip from EVERY junction FIFO queue
        and promote the next waiting ambulance wherever this trip was active controller.
        """
        for j_id in list(cls._junction_states.keys()):
            async with cls._get_junction_lock(j_id):
                state_entry = cls.get_junction_state(j_id)
                if (
                    state_entry.get("controlling_trip_id") == trip_id
                    or trip_id in state_entry.get("waiting_queue", [])
                    or trip_id in (state_entry.get("fifo_entries") or {})
                ):
                    await cls._release_junction_unlocked(j_id, trip_id, reason=reason)

    @classmethod
    def get_all_fifo_queues(cls) -> List[Dict[str, Any]]:
        """Return live per-junction FIFO queues and signal light states for TMC / API visibility."""
        result: List[Dict[str, Any]] = []
        for j_id, state_entry in cls._junction_states.items():
            queue = cls._build_ordered_queue_snapshot(state_entry)
            if state_entry.get("controlling_trip_id") or queue or state_entry.get("state") != SignalState.NORMAL:
                result.append({
                    "junction_id": j_id,
                    "state": state_entry.get("state"),
                    "controlling_trip_id": state_entry.get("controlling_trip_id"),
                    "controlling_ambulance_id": state_entry.get("controlling_ambulance_id"),
                    "approach_direction": state_entry.get("approach_direction"),
                    "lights": state_entry.get("lights"),
                    "queue": queue,
                    "queue_length": len(queue),
                })
        return result

    @classmethod
    async def handle_route_deviation(
        cls,
        trip_id: str,
        new_route_coords: List[List[float]]
    ) -> List[Dict[str, Any]]:
        """
        Handles ambulance route deviation or cancellation:
        - Releases any previously preempted signals & FIFO queue entries no longer on the new route.
        - Promotes queued FIFO ambulances cleanly if this trip left a junction lock.
        - Calculates fresh upcoming junction sequence along the new path (if non-empty).
        """
        # Release FIFO & signal locks for junctions no longer in the new route (or all junctions if clearing)
        new_sequence = await cls.map_route_to_junction_sequence(new_route_coords) if new_route_coords else []
        new_junction_ids = {j.get("junction_id") for j in new_sequence}

        for j_id in list(cls._junction_states.keys()):
            if j_id not in new_junction_ids:
                async with cls._get_junction_lock(j_id):
                    state_entry = cls.get_junction_state(j_id)
                    if (
                        state_entry.get("controlling_trip_id") == trip_id
                        or trip_id in state_entry.get("waiting_queue", [])
                        or trip_id in (state_entry.get("fifo_entries") or {})
                    ):
                        await cls._release_junction_unlocked(j_id, trip_id, reason="ROUTE_CHANGED")

        if not new_route_coords or not ObjectId.is_valid(str(trip_id)):
            return new_sequence

        trip = await db.trips.find_one({"_id": ObjectId(trip_id)})
        if not trip:
            return []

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
        }, target_trip_id=trip_id)

        return new_sequence

