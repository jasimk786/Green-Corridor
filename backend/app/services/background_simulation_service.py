"""Background elapsed-time simulation runner for active SIMULATION trips.

Ensures that when a driver's mobile screen locks, browser minimizes, or SSE
disconnects, active simulated ambulance trips continue progressing smoothly
along their assigned road polyline on the backend, updating junction priority
queues, signal states, and TMC live maps independently per ambulance.
"""

from datetime import datetime
from math import atan2, cos, degrees, radians, sin, sqrt
from typing import Any, Dict, List, Optional, Tuple

from app.database.mongodb import db
from app.realtime.event_broadcaster import broadcaster
from app.services.corridor_intelligence_service import CorridorIntelligenceService

EARTH_RADIUS_M = 6371000.0
GEOFENCE_AUTO_END_KM = 0.12


def _haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    d_lat = radians(lat2 - lat1)
    d_lon = radians(lon2 - lon1)
    a = (
        sin(d_lat / 2.0) ** 2
        + cos(radians(lat1)) * cos(radians(lat2)) * (sin(d_lon / 2.0) ** 2)
    )
    c = 2.0 * atan2(sqrt(a), sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_M * c


def _bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r_lat1 = radians(lat1)
    r_lat2 = radians(lat2)
    d_lon = radians(lon2 - lon1)
    y = sin(d_lon) * cos(r_lat2)
    x = cos(r_lat1) * sin(r_lat2) - sin(r_lat1) * cos(r_lat2) * cos(d_lon)
    return (degrees(atan2(y, x)) + 360.0) % 360.0


def interpolate_along_polyline(
    coords: List[List[float]], traveled_meters: float
) -> Optional[Tuple[float, float, int, float, float, bool]]:
    """Return (lat, lng, bearing_deg, clamped_traveled_m, total_m, arrived) along coords."""
    if not isinstance(coords, list) or len(coords) < 2:
        return None

    segments: List[Tuple[float, float, float, float, float, float, float]] = []
    cumulative = 0.0
    for i in range(len(coords) - 1):
        p1 = coords[i]
        p2 = coords[i + 1]
        if not isinstance(p1, (list, tuple)) or not isinstance(p2, (list, tuple)):
            continue
        if len(p1) < 2 or len(p2) < 2:
            continue
        try:
            lat1, lng1 = float(p1[0]), float(p1[1])
            lat2, lng2 = float(p2[0]), float(p2[1])
        except (TypeError, ValueError):
            continue
        seg_len = _haversine_meters(lat1, lng1, lat2, lng2)
        if seg_len < 0.05:
            continue
        brg = _bearing_deg(lat1, lng1, lat2, lng2)
        segments.append((lat1, lng1, lat2, lng2, seg_len, brg, cumulative))
        cumulative += seg_len

    if not segments or cumulative <= 0.0:
        return None

    clamped = max(0.0, min(traveled_meters, cumulative))
    arrived = clamped >= (cumulative - 0.5)

    chosen = segments[-1]
    for seg in segments:
        if clamped <= seg[6] + seg[4]:
            chosen = seg
            break

    lat1, lng1, lat2, lng2, seg_len, brg, cum_start = chosen
    frac = max(0.0, min(1.0, (clamped - cum_start) / seg_len)) if seg_len > 0 else 0.0
    lat = lat1 + (lat2 - lat1) * frac
    lng = lng1 + (lng2 - lng1) * frac
    return (lat, lng, int(round(brg)) % 360, clamped, cumulative, arrived)


class BackgroundSimulationService:
    """Advances active SIMULATION trips when the frontend client is backgrounded/locked."""

    CLIENT_IDLE_HANDOFF_MS = 3500

    @classmethod
    async def tick_all_running_simulations(cls, now_ms: Optional[int] = None) -> int:
        """Advance any RUNNING simulation trip whose frontend client has been idle >= 3.5s.

        Returns the number of trips advanced.
        """
        current_ms = int(now_ms if now_ms is not None else datetime.utcnow().timestamp() * 1000)
        cursor = db.trips.find({
            "status": "ACTIVE",
            "movementMode": "SIMULATION",
        })
        trips = await cursor.to_list(length=100)
        if not trips:
            return 0

        advanced_count = 0
        for trip in trips:
            if await cls._tick_single_trip(trip, current_ms):
                advanced_count += 1

        if advanced_count > 0:
            try:
                await CorridorIntelligenceService.refresh_predictive_priorities()
            except Exception:
                pass

        return advanced_count

    @classmethod
    async def _tick_single_trip(cls, trip: Dict[str, Any], now_ms: int) -> bool:
        sim_state = trip.get("simulationState") or {}
        if str(sim_state.get("status") or "").upper() != "RUNNING":
            return False

        last_tick_ms = sim_state.get("lastTickMs")
        if last_tick_ms is None:
            return False
        last_tick_ms = int(last_tick_ms)

        elapsed_ms = now_ms - last_tick_ms
        if elapsed_ms < cls.CLIENT_IDLE_HANDOFF_MS:
            return False

        coords = trip.get("routeCoordinates") or []
        speed_kmh = max(5.0, min(130.0, float(sim_state.get("speedKmh") or 44.0)))
        prev_traveled_m = max(0.0, float(sim_state.get("traveledMeters") or 0.0))
        dt_sec = max(0.0, elapsed_ms / 1000.0)
        next_traveled_m = prev_traveled_m + dt_sec * (speed_kmh * 1000.0 / 3600.0)

        interp = interpolate_along_polyline(coords, next_traveled_m)
        if not interp:
            return False

        lat, lng, heading, clamped_m, total_m, arrived = interp
        remaining_m = max(0.0, total_m - clamped_m)
        remaining_km = round(remaining_m / 1000.0, 2)
        travelled_km = round(clamped_m / 1000.0, 2)
        live_speed = 0 if arrived else int(round(speed_kmh))
        rem_eta_min = 0 if arrived else max(1, int(round((remaining_km / max(15.0, speed_kmh)) * 60.0)))

        destination = trip.get("destination") or {}
        dest_lat = destination.get("latitude")
        dest_lng = destination.get("longitude")
        geofence_arrived = arrived
        if dest_lat is not None and dest_lng is not None:
            try:
                dist_to_dest_km = _haversine_meters(lat, lng, float(dest_lat), float(dest_lng)) / 1000.0
                if dist_to_dest_km <= GEOFENCE_AUTO_END_KM:
                    geofence_arrived = True
            except (TypeError, ValueError):
                pass

        trip_id_str = str(trip.get("_id"))
        next_sim_status = "COMPLETED" if geofence_arrived else "RUNNING"

        await db.trips.update_one(
            {"_id": trip.get("_id"), "status": "ACTIVE"},
            {
                "$set": {
                    "lastLocation": {
                        "latitude": lat,
                        "longitude": lng,
                        "timestamp": now_ms,
                        "speedKmh": live_speed,
                        "heading": heading,
                        "movementMode": "SIMULATION",
                    },
                    "simulationState": {
                        "status": next_sim_status,
                        "speedKmh": speed_kmh,
                        "traveledMeters": clamped_m,
                        "totalMeters": total_m,
                        "lastTickMs": now_ms,
                    },
                    "distanceTravelledKm": max(float(trip.get("distanceTravelledKm") or 0.0), travelled_km),
                    "remainingDistanceKm": remaining_km,
                    "remainingEtaMin": rem_eta_min,
                    "updatedAt": datetime.utcnow(),
                }
            },
        )

        try:
            await CorridorIntelligenceService.evaluate_ambulance_progress(
                trip=trip,
                latitude=lat,
                longitude=lng,
                speed_kmh=live_speed,
                heading=heading,
            )
        except Exception:
            pass

        if geofence_arrived:
            completed_now = datetime.utcnow()
            started_at = trip.get("startedAt")
            total_duration_min = 1
            if isinstance(started_at, datetime):
                total_duration_min = max(1, int((completed_now - started_at).total_seconds() / 60.0))

            await db.trips.update_one(
                {"_id": trip.get("_id"), "status": "ACTIVE"},
                {
                    "$set": {
                        "status": "COMPLETED",
                        "completedAt": completed_now,
                        "completionReason": "GEOFENCE_AUTO_END",
                        "emergencyActive": False,
                        "totalDistanceKm": travelled_km,
                        "totalDurationMin": total_duration_min,
                        "endLocation": {
                            "latitude": lat,
                            "longitude": lng,
                            "timestamp": now_ms,
                        },
                    }
                },
            )
            try:
                await CorridorIntelligenceService.release_trip_from_all_queues(trip_id_str, reason="RELEASED")
                if trip.get("ambulanceNumber"):
                    await db.ambulances.update_many(
                        {"vehicleNumber": trip.get("ambulanceNumber")},
                        {"$set": {"status": "Available", "updatedAt": completed_now}},
                    )
            except Exception:
                pass

            try:
                await broadcaster.broadcast(
                    "ambulance:destination_reached",
                    {
                        "tripId": trip_id_str,
                        "hospitalName": trip.get("hospitalName") or "Destination Hospital",
                        "hospitalId": trip.get("hospitalId"),
                        "ambulanceNumber": trip.get("ambulanceNumber"),
                        "driverName": trip.get("driverName"),
                        "arrivedAt": completed_now.isoformat(),
                        "totalDistanceKm": travelled_km,
                        "totalDurationMin": total_duration_min,
                        "status": "COMPLETED",
                    },
                    target_trip_id=trip_id_str,
                )
            except Exception:
                pass
            return True

        try:
            await broadcaster.broadcast(
                "ambulance:location_updated",
                {
                    "tripId": trip_id_str,
                    "latitude": lat,
                    "longitude": lng,
                    "heading": heading,
                    "speedKmh": live_speed,
                    "movementMode": "SIMULATION",
                    "distanceTravelledKm": travelled_km,
                    "remainingDistanceKm": remaining_km,
                    "etaMin": rem_eta_min,
                    "ambulanceNumber": trip.get("ambulanceNumber"),
                    "driverName": trip.get("driverName"),
                    "hospitalName": trip.get("hospitalName"),
                    "destination": trip.get("destination"),
                    "timestamp": now_ms,
                    "isEmergency": trip.get("emergencyActive", True),
                    "simulationTraveledMeters": clamped_m,
                },
                target_trip_id=trip_id_str,
            )
        except Exception:
            pass

        return True

