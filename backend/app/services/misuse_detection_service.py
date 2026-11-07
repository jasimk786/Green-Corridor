"""
Ambulance Misuse Detection & Driver Violation Monitoring Service.

Analyzes real-time GPS telemetry, route adherence, destination proximity,
idle halts, and trip lifecycle events to detect potential misuse or diversion
without interrupting active emergency priority or patient transport.
"""

from datetime import datetime, timedelta
from math import radians, sin, cos, sqrt, atan2
from typing import Dict, Any, List, Optional
import logging

from bson import ObjectId
from app.database.mongodb import db
from app.realtime.event_broadcaster import broadcaster

logger = logging.getLogger(__name__)

# Configurable detection thresholds
ROUTE_DEVIATION_LOW_KM = 0.50      # 500 meters
ROUTE_DEVIATION_MEDIUM_KM = 1.20   # 1.2 kilometers
ROUTE_DEVIATION_HIGH_KM = 2.50     # 2.5 kilometers
GPS_MAX_RELIABLE_ACCURACY_M = 85.0 # Ignore GPS readings with accuracy > 85m
IDLE_STOP_DURATION_SEC = 210       # 3.5 minutes stopped outside geofences
INCIDENT_DEBOUNCE_MINUTES = 4      # Don't duplicate same alert type within 4 min


def calculate_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371.0
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    c = 2 * atan2(sqrt(a), sqrt(1 - a))
    return round(R * c, 3)


def distance_point_to_segment_km(p_lat: float, p_lng: float, a_lat: float, a_lng: float, b_lat: float, b_lng: float) -> float:
    """Calculate the shortest distance in km from point P to line segment AB."""
    ab_dist = calculate_distance_km(a_lat, a_lng, b_lat, b_lng)
    if ab_dist < 0.001:
        return calculate_distance_km(p_lat, p_lng, a_lat, a_lng)
    
    # Projection factor
    dx = b_lng - a_lng
    dy = b_lat - a_lat
    if dx == 0 and dy == 0:
        return calculate_distance_km(p_lat, p_lng, a_lat, a_lng)
        
    t = ((p_lng - a_lng) * dx + (p_lat - a_lat) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    
    proj_lng = a_lng + t * dx
    proj_lat = a_lat + t * dy
    return calculate_distance_km(p_lat, p_lng, proj_lat, proj_lng)


def min_distance_to_polyline_km(lat: float, lng: float, polyline: List[List[float]]) -> float:
    """Find the minimum distance from (lat, lng) to any segment in polyline coordinates."""
    if not polyline or len(polyline) < 2:
        return 0.0
    
    min_dist = float("inf")
    # Sample down dense polylines if > 250 points to preserve CPU
    step = max(1, len(polyline) // 150)
    sampled = polyline[::step]
    if sampled[-1] != polyline[-1]:
        sampled.append(polyline[-1])
        
    for i in range(len(sampled) - 1):
        pt1 = sampled[i]
        pt2 = sampled[i + 1]
        try:
            d = distance_point_to_segment_km(lat, lng, float(pt1[0]), float(pt1[1]), float(pt2[0]), float(pt2[1]))
            if d < min_dist:
                min_dist = d
                if min_dist < 0.05:  # Within 50m of route line, break early
                    break
        except Exception:
            continue
            
    return round(min_dist, 3) if min_dist != float("inf") else 0.0


class MisuseDetectionService:
    @staticmethod
    async def analyze_location_update(
        trip: Dict[str, Any],
        latitude: float,
        longitude: float,
        gps_accuracy_m: Optional[float] = None,
        speed_kmh: float = 0.0
    ) -> Optional[Dict[str, Any]]:
        """
        Runs comprehensive deviation, diversion, and idle stop analysis on an incoming GPS telemetry ping.
        """
        trip_id = str(trip.get("_id") or trip.get("id"))
        
        # 1. GPS Reliability Check
        if gps_accuracy_m and gps_accuracy_m > GPS_MAX_RELIABLE_ACCURACY_M:
            logger.info("Skipping misuse check for trip %s due to low GPS accuracy (%.1fm)", trip_id, gps_accuracy_m)
            return None

        # Check if driver has an accepted or pending explanation
        pending_explanation = trip.get("currentExplanation") or {}
        if pending_explanation.get("status") in {"SUBMITTED", "APPROVED", "EXCUSED"}:
            # Explanation already provided for current journey segment
            return None

        now = datetime.utcnow()
        incidents_generated = []

        # 2. Check Unauthorized Route Deviation
        approved_route = trip.get("approvedRouteCoordinates") or trip.get("routeCoordinates") or []
        if isinstance(approved_route, list) and len(approved_route) >= 2:
            dev_dist_km = min_distance_to_polyline_km(latitude, longitude, approved_route)
            
            # Severity mapping
            if dev_dist_km >= ROUTE_DEVIATION_LOW_KM:
                severity = "LOW"
                if dev_dist_km >= ROUTE_DEVIATION_HIGH_KM:
                    severity = "HIGH"
                elif dev_dist_km >= ROUTE_DEVIATION_MEDIUM_KM:
                    severity = "MEDIUM"

                incident = await MisuseDetectionService._create_or_update_violation(
                    trip=trip,
                    alert_type="UNAUTHORIZED_ROUTE_DEVIATION",
                    severity=severity,
                    message=f"Ambulance is {dev_dist_km:.2f} km off approved route",
                    metrics={
                        "deviationDistanceKm": dev_dist_km,
                        "currentLocation": {"latitude": latitude, "longitude": longitude},
                        "gpsAccuracyM": gps_accuracy_m,
                        "speedKmh": speed_kmh,
                    }
                )
                if incident:
                    incidents_generated.append(incident)

        # 3. Check Unauthorized Hospital Diversion
        destination = trip.get("destination") or {}
        dest_lat = destination.get("latitude")
        dest_lng = destination.get("longitude")
        approved_hospital_id = str(trip.get("hospitalId") or "")
        
        if dest_lat is not None and dest_lng is not None:
            dist_to_approved_hosp = calculate_distance_km(latitude, longitude, float(dest_lat), float(dest_lng))
            
            # Query nearby registered hospitals within 1.5km to see if ambulance is approaching a different hospital
            if dist_to_approved_hosp > 2.0:  # If still > 2km from approved hospital
                all_hosp_docs = await db.hospitals.find({}).limit(100).to_list(length=100)
                approved_str = str(approved_hospital_id)
                other_hospitals = [
                    h for h in all_hosp_docs
                    if str(h.get("status", "")).upper() not in {"REJECTED", "DELETED"}
                    and str(h.get("_id", "")) != approved_str
                ]

                for hosp in other_hospitals:
                    h_lat = hosp.get("latitude")
                    h_lng = hosp.get("longitude")
                    if h_lat and h_lng:
                        d_other = calculate_distance_km(latitude, longitude, float(h_lat), float(h_lng))
                        # If ambulance is within 700m of a different hospital and moving away from approved hospital
                        if d_other <= 0.70:
                            incident = await MisuseDetectionService._create_or_update_violation(
                                trip=trip,
                                alert_type="UNAUTHORIZED_HOSPITAL_DIVERSION",
                                severity="HIGH",
                                message=f"Ambulance is approaching unassigned facility '{hosp.get('name')}' ({d_other:.2f} km) instead of approved hospital '{trip.get('hospitalName')}'",
                                metrics={
                                    "divertedHospitalName": hosp.get("name"),
                                    "divertedHospitalDistanceKm": d_other,
                                    "approvedHospitalDistanceKm": dist_to_approved_hosp,
                                    "currentLocation": {"latitude": latitude, "longitude": longitude},
                                }
                            )
                            if incident:
                                incidents_generated.append(incident)
                            break

        # 4. Check Unexpected Extended Stop Mid-Route
        if speed_kmh < 3.0:
            last_loc = trip.get("lastLocation") or {}
            last_timestamp = last_loc.get("timestamp")
            if last_timestamp:
                try:
                    last_time = datetime.utcfromtimestamp(last_timestamp / 1000.0)
                    idle_sec = (now - last_time).total_seconds()
                    # Check distance from start and destination (don't alert if at origin or at destination)
                    start_loc = trip.get("startLocation") or {}
                    dist_from_start = calculate_distance_km(latitude, longitude, float(start_loc.get("latitude", 0)), float(start_loc.get("longitude", 0)))
                    
                    if idle_sec >= IDLE_STOP_DURATION_SEC and dist_from_start > 0.40 and (dest_lat and calculate_distance_km(latitude, longitude, float(dest_lat), float(dest_lng)) > 0.40):
                        incident = await MisuseDetectionService._create_or_update_violation(
                            trip=trip,
                            alert_type="UNEXPECTED_STOP",
                            severity="MEDIUM",
                            message=f"Ambulance stationary mid-route for {int(idle_sec // 60)} minutes without explanation",
                            metrics={
                                "stopDurationSec": int(idle_sec),
                                "speedKmh": speed_kmh,
                                "currentLocation": {"latitude": latitude, "longitude": longitude},
                            }
                        )
                        if incident:
                            incidents_generated.append(incident)
                except Exception as e:
                    logger.debug("Error checking idle stop: %s", e)

        return incidents_generated[0] if incidents_generated else None

    @staticmethod
    async def _create_or_update_violation(
        trip: Dict[str, Any],
        alert_type: str,
        severity: str,
        message: str,
        metrics: Dict[str, Any]
    ) -> Optional[Dict[str, Any]]:
        """Creates or updates a violation record with debounce and broadcasts real-time SSE alerts."""
        trip_id = str(trip.get("_id") or trip.get("id"))
        now = datetime.utcnow()
        debounce_cutoff = now - timedelta(minutes=INCIDENT_DEBOUNCE_MINUTES)

        # Check existing recent unresolved alert of same type to prevent spam
        recent = await db.ambulance_violations.find_one({
            "tripId": trip_id,
            "alertType": alert_type,
            "resolved": False,
            "updatedAt": {"$gte": debounce_cutoff}
        })

        if recent:
            # Update metrics and return existing without flood
            await db.ambulance_violations.update_one(
                {"_id": recent["_id"]},
                {"$set": {"metrics": metrics, "message": message, "severity": severity, "updatedAt": now}}
            )
            return None

        incident_id = f"VIO-{datetime.utcnow().strftime('%Y%m%d')}-{str(ObjectId())[-4:].upper()}"
        violation_doc = {
            "incidentId": incident_id,
            "tripId": trip_id,
            "ambulanceNumber": trip.get("ambulanceNumber", "KA-09-EM-108"),
            "driverId": str(trip.get("driverId") or "DRV-001"),
            "driverName": trip.get("driverName", "Ambulance Driver"),
            "driverPhone": trip.get("driverPhone"),
            "hospitalId": str(trip.get("hospitalId") or ""),
            "hospitalName": trip.get("hospitalName", "Destination Hospital"),
            "medicalOfficerId": str(trip.get("medicalOfficerId") or ""),
            "medicalOfficerName": trip.get("medicalOfficerName", "Duty Medical Officer"),
            "alertType": alert_type,
            "severity": severity,
            "message": message,
            "metrics": metrics,
            "driverExplanation": None,
            "tmcVerification": {
                "status": "REQUIRES_VERIFICATION",
                "verifiedBy": None,
                "verifiedAt": None,
                "notes": None
            },
            "moDecision": {
                "status": "PENDING",
                "decidedBy": None,
                "decidedAt": None
            },
            "resolved": False,
            "createdAt": now,
            "updatedAt": now,
        }

        await db.ambulance_violations.insert_one(violation_doc)
        
        # Increment active violations count in trip document
        await db.trips.update_one(
            {"_id": trip.get("_id")},
            {"$inc": {"activeViolationsCount": 1}, "$set": {"hasViolations": True, "updatedAt": now}}
        )

        # Broadcast SSE alerts
        event_name = "ambulance:route_deviation"
        if alert_type == "UNAUTHORIZED_HOSPITAL_DIVERSION":
            event_name = "ambulance:unauthorized_destination"
        elif alert_type == "UNEXPECTED_STOP":
            event_name = "ambulance:unexpected_stop"

        broadcast_data = {
            "incidentId": incident_id,
            "tripId": trip_id,
            "ambulanceNumber": violation_doc["ambulanceNumber"],
            "driverName": violation_doc["driverName"],
            "hospitalName": violation_doc["hospitalName"],
            "alertType": alert_type,
            "severity": severity,
            "message": message,
            "metrics": metrics,
            "timestamp": now.isoformat(),
            "status": "Requires Verification"
        }

        try:
            await broadcaster.broadcast(event_name, broadcast_data, target_trip_id=trip_id)
            logger.info("Broadcasted %s alert [%s] for trip %s", event_name, severity, trip_id)
        except Exception as e:
            logger.error("Failed to broadcast violation alert: %s", e)

        return broadcast_data

