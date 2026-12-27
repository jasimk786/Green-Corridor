"""
Trip routes for Green Corridor.

This module provides core trip lifecycle endpoints used by the frontend:
- Start trip
- Location update
- End trip
- Get trip status

Optional helper endpoints are kept lightweight to avoid hard dependencies.
"""

from datetime import datetime
from math import atan2, cos, radians, sin, sqrt
from typing import Optional
import os
import logging

logger = logging.getLogger(__name__)

from bson import ObjectId
from fastapi import APIRouter, Header, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.database.mongodb import db
from app.utils.serializers import doc_to_dict
from app.models.schemas import AuditLog, AuditSearchFilters, AuditLogCreate
from app.realtime.event_broadcaster import broadcaster
from app.services.misuse_detection_service import MisuseDetectionService
from app.services.corridor_intelligence_service import CorridorIntelligenceService, SignalState

router = APIRouter(prefix="/api/trip", tags=["Trip Management"])


def _require_auth(request: Request) -> tuple:
    """Verify that the user is authenticated. Returns (user_id, role)."""
    if not hasattr(request.state, 'user_id'):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    user_id = getattr(request.state, 'user_id', None)
    role = getattr(request.state, 'role', 'driver')
    return user_id, role


def _require_driver_or_admin(request: Request) -> tuple:
    """Verify that the user is authenticated as a driver, admin, medical-officer, or TMC. Returns (user_id, role)."""
    user_id, role = _require_auth(request)
    allowed = {'driver', 'admin', 'medical-officer', 'tmc-operator', 'tmc-supervisor', 'tmc'}
    if role not in allowed:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Authorized operational access required")
    return user_id, role


# Audit logging helper
async def log_audit_event(action: str, module: str, request: Request, reason: Optional[str] = None, success: bool = True, user: Optional[str] = None, role: Optional[str] = None):
    """Log an audit event to the database."""
    try:
        # Get client IP
        client_ip = None
        if hasattr(request, 'client') and request.client:
            client_ip = request.client.host

        # Get user info from request state if available
        if not user and hasattr(request, 'state') and request.state:
            user = getattr(request.state, 'user', None)
        if not role and hasattr(request, 'state') and request.state:
            role = getattr(request.state, 'role', None)

        audit_entry = AuditLog(
            timestamp=datetime.utcnow().isoformat(),
            user=user,
            role=role,
            action=action,
            module=module,
            reason=reason,
            ip_address=client_ip,
            success=success,
        )

        # Insert into audit collection
        await db.audit_logs.insert_one(audit_entry.model_dump(exclude={'id'}))
    except Exception as e:
        # Don't let audit logging break the main functionality
        print(f"Audit logging error: {str(e)}")


def require_audit_reason(module: str):
    """Decorator to ensure Medical Officer actions have a reason."""
    def decorator(func):
        async def wrapper(*args, **kwargs):
            # Check if user is medical-officer
            user_role = None
            for arg in args:
                if hasattr(arg, 'role'):
                    user_role = arg.role
                    break
            # Check kwargs
            if user_role is None:
                for kwarg_name, kwarg_val in kwargs.items():
                    if hasattr(kwarg_val, 'role'):
                        user_role = kwarg_val.role
                        break

            # If medical-officer and action is update/delete, reason is required
            if user_role == 'medical-officer' and reason is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Reason is required for {module} operations by medical officers",
                )

            return await func(*args, **kwargs)
        return wrapper
    return decorator


def auto_audit(action: str, module: str):
    """Decorator to automatically log audit events."""
    def decorator(func):
        async def wrapper(*args, **kwargs):
            request = None
            # Find Request object in args/kwargs
            for arg in args:
                if isinstance(arg, Request):
                    request = arg
                    break
            if request is None:
                for kwarg_name, kwarg_val in kwargs.items():
                    if isinstance(kwarg_val, Request):
                        request = kwarg_val
                        break

            # Execute the original function
            result = await func(*args, **kwargs)

            # Auto-log the audit event
            if request:
                import asyncio
                try:
                    # We'll log asynchronously without waiting
                    asyncio.create_task(
                        log_audit_event(
                            action=action,
                            module=module,
                            request=request,
                            success=True,
                        )
                    )
                except:
                    pass

            return result
        return wrapper
    return decorator


def get_client_ip(request: Request) -> Optional[str]:
    """Extract client IP from request."""
    if request.client:
        return request.client.host
    # Try X-Forwarded-For header
    forwarded_for = request.headers.get('X-Forwarded-For')
    if forwarded_for:
        return forwarded_for.split(',')[0].strip()
    return None


def calculate_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_km = 6371
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    c = 2 * atan2(sqrt(a), sqrt(1 - a))
    return earth_radius_km * c


async def _sync_ambulance_availability(ambulance_number: Optional[str], new_status: str) -> None:
    """Keep db.ambulances availability status synchronized with active trip lifecycle."""
    if not ambulance_number or ambulance_number == "UNKNOWN":
        return
    try:
        await db.ambulances.update_many(
            {"$or": [{"vehicleNumber": ambulance_number}, {"ambulanceId": ambulance_number}, {"id": ambulance_number}]},
            {"$set": {"status": new_status, "updatedAt": datetime.utcnow()}},
        )
    except Exception:
        logger.exception("Failed to sync ambulance %s to %s", ambulance_number, new_status)
        raise


async def _release_trip_corridor_resources(trip_id: str) -> None:
    """Release junction signal locks, FIFO queue entries, and multi-ambulance reservations for a trip."""
    try:
        await CorridorIntelligenceService.release_trip_from_all_queues(trip_id, reason="RELEASED")
    except Exception as ce:
        print(f"Error releasing corridor state for trip {trip_id}: {ce}")
    try:
        now = datetime.utcnow()
        await db.junction_reservations.update_many(
            {"trip_id": trip_id, "status": {"$in": ["RESERVED", "ACTIVE_CROSSING", "QUEUED"]}},
            {"$set": {"status": "RELEASED", "cleared_at": now, "updated_at": now}},
        )
    except Exception as re_err:
        print(f"Error releasing reservations for trip {trip_id}: {re_err}")


class TripStartPayload(BaseModel):
    hospitalId: str = Field(..., description="Destination hospital ID")
    latitude: float = Field(..., description="Starting latitude")
    longitude: float = Field(..., description="Starting longitude")
    hospitalName: Optional[str] = Field(None, description="Destination hospital name")
    hospitalAddress: Optional[str] = Field(None, description="Destination hospital address")
    destinationLatitude: Optional[float] = Field(None, description="Destination latitude")
    destinationLongitude: Optional[float] = Field(None, description="Destination longitude")
    routeDistanceKm: Optional[float] = Field(None, description="Route distance in kilometers")
    routeEtaMin: Optional[float] = Field(None, description="Estimated route time in minutes")
    routeNote: Optional[str] = Field(None, description="Driver-selected route summary")
    signalCount: Optional[int] = Field(None, description="Nearby route signal count")
    signalDensityPerKm: Optional[float] = Field(None, description="Signals per route kilometer")
    routeSwitchCount: Optional[int] = Field(None, description="How many reroutes were performed")
    routeLastSwitchReason: Optional[str] = Field(None, description="Most recent reroute reason")
    routeLastSwitchFrom: Optional[str] = Field(None, description="Route label before reroute")
    routeLastSwitchTo: Optional[str] = Field(None, description="Route label after reroute")
    routeLastSwitchedAt: Optional[str] = Field(None, description="Latest reroute timestamp")
    ambulanceNumber: Optional[str] = Field(None, description="Ambulance vehicle number")
    driverId: Optional[str] = Field(None, description="Driver user ID")
    driverName: Optional[str] = Field(None, description="Driver name")
    sessionId: Optional[str] = Field(None, description="Unique browser/tab ambulance session ID")
    replaceTripId: Optional[str] = Field(None, description="Optional previous trip ID to explicitly supersede")
    emergencyReason: Optional[str] = Field(None, description="Emergency trip reason")
    routeCoordinates: Optional[list] = Field(None, description="Approved route coordinate list [[lat, lng], ...]")


class LocationUpdatePayload(BaseModel):
    tripId: str = Field(..., description="Active trip ID")
    latitude: float = Field(..., description="Current latitude")
    longitude: float = Field(..., description="Current longitude")
    heading: Optional[float] = Field(0, description="Compass heading in degrees (0-360)")
    speedKmh: Optional[float] = Field(None, description="Current speed in km/h")
    movementMode: Optional[str] = Field("REAL_GPS", description="Movement source mode: REAL_GPS or SIMULATION")
    routeDistanceTravelledKm: Optional[float] = Field(None, description="Cumulative route distance travelled in km")
    timestamp: Optional[int] = Field(None, description="GPS timestamp in milliseconds")
    gpsAccuracyM: Optional[float] = Field(None, description="GPS accuracy in meters")
    batteryLevel: Optional[float] = Field(None, description="Device battery percentage")
    signalType: Optional[str] = Field(None, description="Network signal type")
    simulationStatus: Optional[str] = Field(None, description="Simulation lifecycle status: RUNNING, PAUSED, STOPPED, COMPLETED")
    simulationSpeedKmh: Optional[float] = Field(None, description="Simulation speed in km/h")
    simulationTraveledMeters: Optional[float] = Field(None, description="Simulation traveled distance in meters")


class TripEndPayload(BaseModel):
    tripId: str = Field(..., description="Trip ID to end")


class ManualAlertPayload(BaseModel):
    tripId: str = Field(..., description="Trip ID requiring manual control")
    reason: Optional[str] = Field(None, description="Optional alert reason")
    latitude: Optional[float] = Field(None, description="Current latitude")
    longitude: Optional[float] = Field(None, description="Current longitude")


class ManualAlertClearPayload(BaseModel):
    tripId: str = Field(..., description="Trip ID to clear emergency state")
    reason: Optional[str] = Field(None, description="Optional clear reason")


class HardwareButtonPayload(BaseModel):
    tripId: str = Field(..., description="Active trip ID")
    deviceId: str = Field(..., description="Hardware button device ID")
    reason: Optional[str] = Field(None, description="Optional reason")
    latitude: Optional[float] = Field(None, description="Current latitude")
    longitude: Optional[float] = Field(None, description="Current longitude")
    pressedAt: Optional[int] = Field(None, description="Button press time in ms")


class RouteSwitchPayload(BaseModel):
    tripId: str = Field(..., description="Active trip ID")
    reason: Optional[str] = Field(None, description="Reason for reroute")
    fromRouteLabel: Optional[str] = Field(None, description="Previous route label")
    toRouteLabel: Optional[str] = Field(None, description="New route label")
    fromEtaMin: Optional[float] = Field(None, description="Previous route ETA in minutes")
    toEtaMin: Optional[float] = Field(None, description="New route ETA in minutes")
    trafficLevel: Optional[str] = Field(None, description="Traffic level prompting reroute")
    redSignals: Optional[int] = Field(None, description="Red signal count on previous route")
    newRouteCoordinates: Optional[list] = Field(None, description="Recalculated polyline coordinates [[lat, lng], ...]")
    distanceKm: Optional[float] = Field(None, description="Recalculated route distance in km")


class HospitalChangePayload(BaseModel):
    tripId: str = Field(..., description="Active trip ID")
    hospitalId: Optional[str] = Field(None, description="New destination hospital ID")
    hospitalName: str = Field(..., description="New destination hospital name")
    hospitalAddress: Optional[str] = Field(None, description="New destination hospital address")
    destination: dict = Field(..., description="{'latitude': float, 'longitude': float}")
    route: Optional[dict] = Field(None, description="New route metadata {distanceKm, etaMin}")
    routeCoordinates: Optional[list] = Field(None, description="New route polyline coordinates [[lat, lng], ...]")


class DriverExplanationPayload(BaseModel):
    tripId: str = Field(..., description="Active trip ID")
    incidentId: Optional[str] = Field(None, description="Optional specific incident ID")
    reasonCategory: str = Field(..., description="Reason category (ROAD_BLOCKED, HEAVY_TRAFFIC, PATIENT_DETERIORATED, HOSPITAL_DIVERTED, GPS_GLITCH, OTHER)")
    explanationText: str = Field(..., description="Detailed explanation submitted by driver")


class DestinationChangeRequestPayload(BaseModel):
    tripId: str = Field(..., description="Active trip ID")
    newHospitalId: str = Field(..., description="Requested destination hospital ID")
    newHospitalName: Optional[str] = Field(None, description="Hospital name")
    reason: str = Field(..., description="Reason for destination change")


class DestinationChangeDecisionPayload(BaseModel):
    tripId: str = Field(..., description="Active trip ID")
    requestId: Optional[str] = Field(None, description="Request ID")
    approved: bool = Field(..., description="True if authorized by MO, False if rejected")
    notes: Optional[str] = Field(None, description="Medical officer clinical decision notes")


class TmcIncidentVerifyPayload(BaseModel):
    incidentId: str = Field(..., description="Violation incident ID")
    status: str = Field(..., description="Verification status (VERIFIED, EXCUSED, ESCALATED)")
    notes: Optional[str] = Field(None, description="TMC supervisor verification notes")


@router.post("/start", summary="Start Emergency Trip")
async def start_trip(payload: TripStartPayload, request: Request):
    user_id, role = _require_driver_or_admin(request)
    
    driver_id = payload.driverId or user_id
    driver = None
    if driver_id:
        if ObjectId.is_valid(str(driver_id)):
            try:
                driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
            except Exception:
                pass
        if not driver:
            driver = await db.drivers.find_one({
                "$or": [{"_id": str(driver_id)}, {"driverId": str(driver_id)}, {"id": str(driver_id)}, {"username": str(driver_id)}, {"email": str(driver_id)}]
            })
        if not driver and ObjectId.is_valid(str(driver_id)):
            driver = await db.users.find_one({"_id": ObjectId(driver_id)})
        if not driver:
            driver = await db.users.find_one({
                "$or": [{"_id": str(driver_id)}, {"driverId": str(driver_id)}, {"username": str(driver_id)}, {"email": str(driver_id)}]
            })

    if driver:
        driver_status = str(driver.get("status", "")).upper()
        if driver_status not in {"ACTIVE", "APPROVED"} and role != "admin":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Driver account status is '{driver_status}'. Needs approval before starting trips.")
    elif role != "admin":
        driver = {"_id": user_id, "name": payload.driverName or "Driver", "status": "ACTIVE", "driverId": "DRV-001"}

    ambulance_num = payload.ambulanceNumber or (driver.get("ambulanceNumber") if driver else None) or (driver.get("ambulanceId") if driver else None) or "KA-09-EM-108"

    # Only conclude a prior ACTIVE trip belonging to THIS exact browser/session (or explicit replaceTripId).
    # Never cancel another simultaneous ambulance or another user's active route!
    if payload.replaceTripId and ObjectId.is_valid(str(payload.replaceTripId)):
        await db.trips.update_many(
            {"_id": ObjectId(payload.replaceTripId), "status": "ACTIVE"},
            {"$set": {
                "status": "COMPLETED",
                "completedAt": datetime.utcnow(),
                "completionReason": "SUPERSEDED_BY_SAME_SESSION",
                "emergencyActive": False,
                "updatedAt": datetime.utcnow(),
            }}
        )
        await _release_trip_corridor_resources(str(payload.replaceTripId))
    elif payload.sessionId:
        prev_session_trips = await db.trips.find({"sessionId": payload.sessionId, "status": "ACTIVE"}).to_list(length=10)
        if isinstance(prev_session_trips, list):
            for prev_t in prev_session_trips:
                if isinstance(prev_t, dict) and prev_t.get("_id"):
                    await _release_trip_corridor_resources(str(prev_t["_id"]))
        await db.trips.update_many(
            {"sessionId": payload.sessionId, "status": "ACTIVE"},
            {"$set": {
                "status": "COMPLETED",
                "completedAt": datetime.utcnow(),
                "completionReason": "SUPERSEDED_BY_SAME_SESSION",
                "emergencyActive": False,
                "updatedAt": datetime.utcnow(),
            }}
        )

    # Ensure simultaneous users sharing a demo fallback vehicle get independent IDs
    if payload.sessionId:
        existing_other = await db.trips.find_one({
            "ambulanceNumber": ambulance_num,
            "status": "ACTIVE",
            "sessionId": {"$ne": payload.sessionId},
        })
        if isinstance(existing_other, dict) and existing_other.get("_id"):
            suffix = str(payload.sessionId).strip()[-4:].upper()
            ambulance_num = f"{ambulance_num}-{suffix}"

    hospital = None
    hospital_name = payload.hospitalName or "Unknown Hospital"
    hospital_address = payload.hospitalAddress
    hosp_id = payload.hospitalId

    try:
        hospital = await db.hospitals.find_one({"_id": ObjectId(hosp_id)})
    except Exception:
        pass
    if not hospital:
        hospital = await db.hospitals.find_one({"$or": [{"id": hosp_id}, {"registrationNumber": hosp_id}, {"name": hospital_name}]})

    if hospital:
        hospital_name = hospital.get("name", hospital_name)
        hospital_address = hospital.get("address", hospital_address)
        hosp_id = str(hospital.get("_id"))

    # Associate Medical Officer details with the destination hospital
    mo = None
    if hospital:
        mo = await db.medical_officers.find_one({
            "$or": [
                {"hospitalId": str(hospital.get("_id"))},
                {"hospitalId": str(hospital.get("id")) if hospital.get("id") else "none"},
                {"hospitalName": hospital.get("name") if hospital.get("name") else "none"},
            ],
            "status": "ACTIVE"
        })
    if not mo and payload.hospitalId:
        mo = await db.medical_officers.find_one({"hospitalId": payload.hospitalId, "status": "ACTIVE"})
    if not mo:
        mo = await db.medical_officers.find_one({"status": "ACTIVE"})

    mo_id = str(mo.get("_id")) if mo else None
    mo_name = mo.get("name") if mo else "Dr. Duty Medical Officer"
    mo_phone = mo.get("phone") or mo.get("contactNumber") if mo else "+91 83104 39565"
    mo_email = mo.get("email") if mo else "doctor@greencorridor.com"

    # Ambulance details
    amb_doc = await db.ambulances.find_one({"$or": [{"vehicleNumber": ambulance_num}, {"ambulanceId": ambulance_num}, {"id": ambulance_num}]})
    amb_type = amb_doc.get("vehicleType", "Advanced Life Support (ALS)") if amb_doc else "Advanced Life Support (ALS)"

    now = datetime.utcnow()
    trip = {
        "hospitalId": hosp_id,
        "hospitalName": hospital_name,
        "hospitalAddress": hospital_address,
        "medicalOfficerId": mo_id,
        "medicalOfficerName": mo_name,
        "medicalOfficerPhone": mo_phone,
        "medicalOfficerEmail": mo_email,
        "ambulanceNumber": ambulance_num,
        "ambulanceType": amb_type,
        "driverId": str(driver.get("_id", user_id)) if driver else str(user_id),
        "driverCode": str(payload.driverId or (driver.get("driverId") if driver else "DRV-001")),
        "driverName": payload.driverName or (driver.get("name") if driver else "Ambulance Driver"),
        "driverPhone": driver.get("phone") or driver.get("mobileNumber") if driver else None,
        "startLocation": {
            "latitude": payload.latitude,
            "longitude": payload.longitude,
            "timestamp": int(now.timestamp() * 1000)
        },
        "lastLocation": {
            "latitude": payload.latitude,
            "longitude": payload.longitude,
            "timestamp": int(now.timestamp() * 1000)
        },
        "destination": {
            "latitude": payload.destinationLatitude,
            "longitude": payload.destinationLongitude,
        },
        "emergencyReason": payload.emergencyReason or "CRITICAL_EMERGENCY_TRANSPORT",
        "authorizationStatus": "APPROVED",
        "authorizedAt": now,
        "authorizedBy": mo_name,
        "approvedRouteCoordinates": payload.routeCoordinates or [],
        "routeCoordinates": payload.routeCoordinates or [],
        "originalRouteCoordinates": payload.routeCoordinates or [],
        "sessionId": payload.sessionId,
        "activeViolationsCount": 0,
        "hasViolations": False,
        "route": {
            "distanceKm": payload.routeDistanceKm,
            "etaMin": payload.routeEtaMin,
            "note": payload.routeNote,
            "signalCount": payload.signalCount,
            "signalDensityPerKm": payload.signalDensityPerKm,
            "switchCount": payload.routeSwitchCount or 0,
            "lastSwitchReason": payload.routeLastSwitchReason,
            "lastSwitchFrom": payload.routeLastSwitchFrom,
            "lastSwitchTo": payload.routeLastSwitchTo,
            "lastSwitchedAt": payload.routeLastSwitchedAt,
            "switchEvents": [],
        },
        "status": "ACTIVE",
        "emergencyActive": True,
        "startedAt": now,
        "createdAt": now,
        "updatedAt": now,
    }

    res = await db.trips.insert_one(trip)
    trip["_id"] = res.inserted_id
    trip["id"] = str(res.inserted_id)

    await _sync_ambulance_availability(ambulance_num, "Emergency" if trip.get("emergencyActive", True) else "On Trip")

    # Initial trip location entry
    await db.trip_locations.insert_one({
        "tripId": str(res.inserted_id),
        "latitude": payload.latitude,
        "longitude": payload.longitude,
        "timestamp": int(now.timestamp() * 1000)
    })

    # Audit log entry
    await db.audit_logs.insert_one({
        "module": "Trip Management",
        "action": "START_TRIP",
        "tripId": str(res.inserted_id),
        "driverId": trip["driverId"],
        "ambulanceNumber": ambulance_num,
        "hospitalName": hospital_name,
        "medicalOfficerName": mo_name,
        "timestamp": now.isoformat()
    })

    # Broadcast trip:started via SSE Event Hub
    try:
        await broadcaster.broadcast("trip:started", {
            "tripId": str(res.inserted_id),
            "ambulanceNumber": ambulance_num,
            "hospitalId": hosp_id,
            "hospitalName": hospital_name,
            "hospitalAddress": hospital_address,
            "driverName": trip["driverName"],
            "driverPhone": trip.get("driverPhone"),
            "medicalOfficerName": mo_name,
            "startLocation": trip["startLocation"],
            "destination": trip["destination"],
            "route": trip["route"],
            "status": "ACTIVE",
            "startedAt": now.isoformat(),
        }, target_trip_id=str(res.inserted_id))
    except Exception as e:
        print(f"Broadcast trip:started error: {e}")

    try:
        import asyncio
        from app.services.route_management_service import RouteManagementService
        asyncio.create_task(RouteManagementService.coordinate_active_routes(trigger_trip_id=str(res.inserted_id)))
    except Exception:
        pass

    return doc_to_dict(trip)


@router.post("/location-update", summary="Update Location")
@router.post("/location", summary="Update Location (alias)")
async def location_update(payload: LocationUpdatePayload, request: Request):
    user_id, role = _require_driver_or_admin(request)
    GEOFENCE_AUTO_END_KM = 0.12

    # Validate coordinate legality (reject NaN, out-of-range, or Null Island 0,0)
    if (
        not (-90.0 <= payload.latitude <= 90.0)
        or not (-180.0 <= payload.longitude <= 180.0)
        or (abs(payload.latitude) < 0.0001 and abs(payload.longitude) < 0.0001)
    ):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid GPS coordinates")

    try:
        trip_oid = ObjectId(payload.tripId)
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid trip ID format")

    active_trip = await db.trips.find_one({"_id": trip_oid, "status": "ACTIVE"})
    if not active_trip:
        ended = await db.trips.find_one({"_id": trip_oid})
        if ended:
            return {"status": "Trip completed", "autoEnded": True}
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active trip not found")

    now_ms = int(datetime.utcnow().timestamp() * 1000)
    incoming_ts = int(payload.timestamp) if payload.timestamp is not None else now_ms
    requested_mode = str(payload.movementMode or "REAL_GPS").strip().upper()
    if requested_mode not in {"REAL_GPS", "SIMULATION"}:
        requested_mode = "REAL_GPS"

    prev_loc = active_trip.get("lastLocation") or {}
    prev_ts = prev_loc.get("timestamp")
    prev_mode = str(active_trip.get("movementMode") or prev_loc.get("movementMode") or "").upper()

    # Reject out-of-order / outdated updates by timestamp
    if prev_ts is not None and incoming_ts < int(prev_ts):
        return {
            "status": "Ignored stale out-of-order GPS update",
            "ignored": True,
            "reason": "STALE_TIMESTAMP",
            "distanceTravelledKm": active_trip.get("distanceTravelledKm", 0.0),
            "remainingDistanceKm": active_trip.get("remainingDistanceKm"),
            "remainingEtaMin": active_trip.get("remainingEtaMin"),
        }

    # Mode isolation: SIMULATION updates must NEVER overwrite active REAL_GPS hardware telemetry
    if requested_mode == "SIMULATION" and prev_mode == "REAL_GPS" and prev_ts is not None:
        if (incoming_ts - int(prev_ts)) < 15000 and str(prev_loc.get("source") or "").startswith("esp32"):
            return {
                "status": "Ignored simulation update while real hardware GPS is active",
                "ignored": True,
                "reason": "REAL_GPS_PRIORITY",
                "movementMode": "REAL_GPS",
            }

    # Real GPS reliability checks: accuracy & jump rejection
    delta_step_km = 0.0
    if prev_loc.get("latitude") is not None and prev_loc.get("longitude") is not None:
        try:
            delta_step_km = calculate_distance_km(
                float(prev_loc["latitude"]),
                float(prev_loc["longitude"]),
                payload.latitude,
                payload.longitude,
            )
        except Exception:
            delta_step_km = 0.0

    if requested_mode == "REAL_GPS":
        if payload.gpsAccuracyM is not None and payload.gpsAccuracyM > 250.0 and prev_loc.get("latitude") is not None:
            return {
                "status": "Ignored poor-accuracy GPS fix; holding last confirmed location",
                "ignored": True,
                "reason": "POOR_GPS_ACCURACY",
                "gpsAccuracyM": payload.gpsAccuracyM,
            }
        if prev_ts is not None and prev_loc.get("latitude") is not None:
            dt_hr = max(0.0001, (incoming_ts - int(prev_ts)) / 3600000.0)
            implied_kmh = delta_step_km / dt_hr
            if (incoming_ts - int(prev_ts)) < 15000 and delta_step_km > 0.35 and implied_kmh > 220.0:
                return {
                    "status": "Ignored unrealistic GPS jump; holding last confirmed location",
                    "ignored": True,
                    "reason": "UNREALISTIC_GPS_JUMP",
                }

    doc = {
        "tripId": payload.tripId,
        "latitude": payload.latitude,
        "longitude": payload.longitude,
        "timestamp": incoming_ts,
        "heading": float(payload.heading or 0),
        "speedKmh": payload.speedKmh,
        "movementMode": requested_mode,
        "gpsAccuracyM": payload.gpsAccuracyM,
        "batteryLevel": payload.batteryLevel,
        "signalType": payload.signalType,
    }

    # Skip redundant DB point inserts for identical stationary pings (<2m & <8s)
    is_duplicate_static = (
        delta_step_km < 0.002
        and prev_ts is not None
        and (incoming_ts - int(prev_ts)) < 8000
    )
    if not is_duplicate_static:
        await db.trip_locations.insert_one(doc)

    # Derive reliable heading & speed
    computed_heading = int(round(float(payload.heading or 0))) % 360
    if (payload.heading is None or payload.heading == 0) and delta_step_km >= 0.002 and prev_loc.get("latitude") is not None:
        try:
            computed_heading = int(round(CorridorIntelligenceService.calculate_bearing(
                float(prev_loc["latitude"]),
                float(prev_loc["longitude"]),
                payload.latitude,
                payload.longitude,
            ))) % 360
        except Exception:
            pass

    live_speed_kmh = 0
    if payload.speedKmh is not None and payload.speedKmh >= 0:
        live_speed_kmh = int(round(min(150.0, float(payload.speedKmh))))
    elif prev_ts is not None and (incoming_ts - int(prev_ts)) > 200 and delta_step_km >= 0.002:
        t_diff_hr = (incoming_ts - int(prev_ts)) / 3600000.0
        calc_speed = int(delta_step_km / t_diff_hr)
        if 0 <= calc_speed < 150:
            live_speed_kmh = calc_speed

    # Cumulative distance travelled monotonically along the trip
    prev_travelled = float(active_trip.get("distanceTravelledKm") or 0.0)
    if payload.routeDistanceTravelledKm is not None and payload.routeDistanceTravelledKm >= prev_travelled:
        travelled_km = round(float(payload.routeDistanceTravelledKm), 2)
    else:
        travelled_km = round(prev_travelled + (delta_step_km if delta_step_km >= 0.002 else 0.0), 2)

    destination = active_trip.get("destination") or {}
    dest_lat = destination.get("latitude")
    dest_lng = destination.get("longitude")

    try:
        dest_lat = float(dest_lat) if dest_lat is not None else None
        dest_lng = float(dest_lng) if dest_lng is not None else None
    except (TypeError, ValueError):
        dest_lat = None
        dest_lng = None

    if dest_lat is not None and dest_lng is not None:
        distance_to_destination_km = calculate_distance_km(
            payload.latitude,
            payload.longitude,
            dest_lat,
            dest_lng,
        )

        ref_speed_kmh = max(20.0, float(live_speed_kmh or 35.0))
        rem_eta_min = max(1, int(round((distance_to_destination_km / ref_speed_kmh) * 60.0)))

        # Update lastLocation in trip
        trip_set_fields: dict = {
            "movementMode": requested_mode,
            "lastLocation": {
                "latitude": payload.latitude,
                "longitude": payload.longitude,
                "timestamp": incoming_ts,
                "speedKmh": live_speed_kmh,
                "heading": computed_heading,
                "movementMode": requested_mode,
                "accuracyM": payload.gpsAccuracyM,
            },
            "distanceTravelledKm": travelled_km,
            "remainingDistanceKm": round(distance_to_destination_km, 2),
            "remainingEtaMin": rem_eta_min,
            "updatedAt": datetime.utcnow(),
        }
        if requested_mode == "SIMULATION" and (
            payload.simulationStatus is not None or payload.simulationTraveledMeters is not None
        ):
            existing_sim = dict(active_trip.get("simulationState") or {})
            sim_status_norm = str(
                payload.simulationStatus or existing_sim.get("status") or "RUNNING"
            ).strip().upper()
            if sim_status_norm not in {"IDLE", "RUNNING", "PAUSED", "STOPPED", "COMPLETED"}:
                sim_status_norm = "RUNNING"
            trip_set_fields["simulationState"] = {
                "status": sim_status_norm,
                "speedKmh": float(
                    payload.simulationSpeedKmh
                    if payload.simulationSpeedKmh is not None
                    else (existing_sim.get("speedKmh") or live_speed_kmh or 44.0)
                ),
                "traveledMeters": float(
                    payload.simulationTraveledMeters
                    if payload.simulationTraveledMeters is not None
                    else existing_sim.get("traveledMeters", 0.0)
                ),
                "lastTickMs": incoming_ts,
            }
        elif requested_mode == "REAL_GPS" and (active_trip.get("simulationState") or {}).get("status") == "RUNNING":
            existing_sim = dict(active_trip.get("simulationState") or {})
            existing_sim["status"] = "STOPPED"
            existing_sim["lastTickMs"] = incoming_ts
            trip_set_fields["simulationState"] = existing_sim

        await db.trips.update_one(
            {"_id": active_trip.get("_id")},
            {"$set": trip_set_fields}
        )

        # Real-time Route-Aware Corridor Intelligence & Signal Preemption
        corridor_info = None
        try:
            corridor_info = await CorridorIntelligenceService.evaluate_ambulance_progress(
                trip=active_trip,
                latitude=payload.latitude,
                longitude=payload.longitude,
                speed_kmh=live_speed_kmh,
                heading=computed_heading,
            )
            await CorridorIntelligenceService.refresh_predictive_priorities()
        except Exception as ci_err:
            print(f"Corridor intelligence evaluation error: {ci_err}")

        # Smart Ambulance Misuse & Deviation Detection (for REAL_GPS trips)
        if requested_mode == "REAL_GPS":
            try:
                await MisuseDetectionService.analyze_location_update(
                    trip=active_trip,
                    latitude=payload.latitude,
                    longitude=payload.longitude,
                    gps_accuracy_m=payload.gpsAccuracyM,
                    speed_kmh=live_speed_kmh,
                )
            except Exception as misuse_err:
                logger.error("Misuse detection error on trip %s: %s", payload.tripId, misuse_err)

        # Check hospital arrival geofence (120m)
        if distance_to_destination_km <= GEOFENCE_AUTO_END_KM:
            completed_now = datetime.utcnow()
            started_at = active_trip.get("startedAt")
            total_duration_min = 1
            if isinstance(started_at, datetime):
                total_duration_min = max(1, int((completed_now - started_at).total_seconds() / 60.0))

            completion = await db.trips.update_one(
                {"_id": active_trip.get("_id"), "status": "ACTIVE"},
                {
                    "$set": {
                        "status": "COMPLETED",
                        "completedAt": completed_now,
                        "completionReason": "GEOFENCE_AUTO_END",
                        "emergencyActive": False,
                        "totalDistanceKm": travelled_km,
                        "totalDurationMin": total_duration_min,
                        "endLocation": {
                            "latitude": payload.latitude,
                            "longitude": payload.longitude,
                            "timestamp": incoming_ts,
                        },
                    }
                },
            )
            if not completion.modified_count:
                raise HTTPException(status_code=409, detail="Trip is no longer active")
            await _release_trip_corridor_resources(payload.tripId)
            await _sync_ambulance_availability(active_trip.get("ambulanceNumber"), "Available")

            arrival_payload = {
                "tripId": payload.tripId,
                "hospitalName": active_trip.get("hospitalName") or "Destination Hospital",
                "hospitalId": active_trip.get("hospitalId"),
                "ambulanceNumber": active_trip.get("ambulanceNumber"),
                "driverName": active_trip.get("driverName"),
                "arrivedAt": completed_now.isoformat(),
                "totalDistanceKm": travelled_km,
                "totalDurationMin": total_duration_min,
                "status": "COMPLETED",
            }
            try:
                await broadcaster.broadcast("ambulance:destination_reached", arrival_payload, target_trip_id=payload.tripId)
            except Exception as e:
                print(f"Broadcast arrival error: {e}")

            return {
                "status": "Trip auto-completed",
                "autoEnded": True,
                "message": "Reached hospital geofence",
                "distanceToDestinationKm": distance_to_destination_km,
                "arrivalSummary": arrival_payload
            }

        # Approaching hospital alert (< 600m)
        if distance_to_destination_km <= 0.60:
            try:
                await broadcaster.broadcast("ambulance:approaching_hospital", {
                    "tripId": payload.tripId,
                    "hospitalName": active_trip.get("hospitalName"),
                    "distanceRemainingKm": round(distance_to_destination_km, 2),
                    "etaMin": rem_eta_min,
                    "ambulanceNumber": active_trip.get("ambulanceNumber"),
                }, target_trip_id=payload.tripId)
            except Exception:
                pass

        # Broadcast live location update consistently to all connected dashboards
        try:
            await broadcaster.broadcast("ambulance:location_updated", {
                "tripId": payload.tripId,
                "latitude": payload.latitude,
                "longitude": payload.longitude,
                "heading": computed_heading,
                "speedKmh": live_speed_kmh,
                "movementMode": requested_mode,
                "distanceTravelledKm": travelled_km,
                "remainingDistanceKm": round(distance_to_destination_km, 2),
                "etaMin": rem_eta_min,
                "ambulanceNumber": active_trip.get("ambulanceNumber"),
                "driverName": active_trip.get("driverName"),
                "hospitalName": active_trip.get("hospitalName"),
                "destination": active_trip.get("destination"),
                "timestamp": incoming_ts,
                "gpsAccuracyM": payload.gpsAccuracyM,
                "batteryLevel": payload.batteryLevel,
                "signalType": payload.signalType,
                "isEmergency": active_trip.get("emergencyActive", True),
            }, target_trip_id=payload.tripId)
        except Exception as e:
            print(f"Broadcast location update error: {e}")

        return {
            "status": "Location updated",
            "distanceToDestinationKm": distance_to_destination_km,
            "speedKmh": live_speed_kmh,
            "heading": computed_heading,
            "movementMode": requested_mode,
            "distanceTravelledKm": travelled_km,
            "remainingEtaMin": rem_eta_min,
        }

    return {"status": "Location updated"}


@router.post("/end", summary="End Trip")
async def end_trip(payload: TripEndPayload, request: Request):
    user_id, role = _require_driver_or_admin(request)
    try:
        oid = ObjectId(payload.tripId)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid trip ID format",
        )

    trip = await db.trips.find_one({"_id": oid})
    if not trip:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trip not found")

    if role == "driver":
        trip_driver_id = str(trip.get("driverId") or "")
        trip_driver_code = str(trip.get("driverCode") or "")
        if trip_driver_id != str(user_id) and trip_driver_code != str(user_id):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to end another driver's trip")

    now = datetime.utcnow()
    started_at = trip.get("startedAt")
    total_duration_min = 1
    if isinstance(started_at, datetime):
        total_duration_min = max(1, int((now - started_at).total_seconds() / 60.0))

    result = await db.trips.update_one(
        {"_id": oid, "status": "ACTIVE"},
        {"$set": {
            "status": "COMPLETED",
            "completedAt": now,
            "emergencyActive": False,
            "completionReason": "MANUAL_END_BY_DRIVER",
            "totalDurationMin": total_duration_min,
            "updatedAt": now
        }},
    )

    if not result.modified_count:
        raise HTTPException(status_code=409, detail="Trip is no longer active")
    await _release_trip_corridor_resources(str(oid))
    await _sync_ambulance_availability(trip.get("ambulanceNumber"), "Available")

    try:
        await broadcaster.broadcast("trip:completed", {
            "tripId": str(oid),
            "status": "COMPLETED",
            "completedAt": now.isoformat(),
            "completionReason": "MANUAL_END_BY_DRIVER",
            "totalDistanceKm": trip.get("distanceTravelledKm", trip.get("route", {}).get("distanceKm", 0)),
            "totalDurationMin": total_duration_min,
            "hospitalName": trip.get("hospitalName"),
            "ambulanceNumber": trip.get("ambulanceNumber"),
        }, target_trip_id=str(oid))
    except Exception as e:
        print(f"Broadcast trip:completed error: {e}")

    return {"success": True, "message": "Trip ended successfully", "tripId": str(oid), "status": "COMPLETED"}


@router.post("/cancel", summary="Cancel Trip")
async def cancel_trip(payload: TripEndPayload, request: Request):
    user_id, role = _require_driver_or_admin(request)
    try:
        oid = ObjectId(payload.tripId)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid trip ID format",
        )

    query = {"_id": oid, "status": "ACTIVE"}
    if role == "driver":
        query["driverId"] = str(user_id)

    existing_trip = await db.trips.find_one_and_update(
        query,
        {"$set": {"status": "CANCELLED", "completedAt": datetime.utcnow(), "emergencyActive": False}},
    )

    if not existing_trip:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Active trip not found or already completed/cancelled",
        )

    await _release_trip_corridor_resources(str(oid))
    await _sync_ambulance_availability(existing_trip.get("ambulanceNumber"), "Available")

    return {"success": True, "message": "Trip cancelled"}


@router.post("/manual-alert", summary="Manual Alert")
async def manual_alert(payload: ManualAlertPayload, request: Request):
    user_id, role = _require_driver_or_admin(request)
    try:
        trip_oid = ObjectId(payload.tripId)
    except Exception:
        trip_oid = None

    trip_filter = {"_id": trip_oid} if trip_oid else {"_id": payload.tripId}
    trip = await db.trips.find_one(trip_filter)

    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Trip not found",
        )

    event = {
        "type": "manual",
        "trigger": "dashboard",
        "reason": payload.reason or "Manual alert triggered",
        "latitude": payload.latitude,
        "longitude": payload.longitude,
        "at": datetime.utcnow().isoformat(),
    }

    existing_events = trip.get("emergencyEvents")
    if not isinstance(existing_events, list):
        existing_events = []
    existing_events.append(event)

    await db.trips.update_one(
        {"_id": trip.get("_id")},
        {
            "$set": {
                "emergencyActive": True,
                "emergencyLastAlertAt": event["at"],
                "emergencyLastReason": event["reason"],
            },
            "$push": {"emergencyEvents": {"$each": [event], "$slice": -30}},
        },
    )

    return {
        "status": "MANUAL_ALERT_RECORDED",
        "tripId": payload.tripId,
        "reason": event["reason"],
        "location": {
            "latitude": payload.latitude,
            "longitude": payload.longitude,
        },
        "controllerCommand": {
            "type": "GREEN_CORRIDOR_REQUEST",
            "tripId": payload.tripId,
            "priority": "HIGH",
        },
    }


@router.post("/manual-alert-clear", summary="Clear Manual Alert")
async def manual_alert_clear(payload: ManualAlertClearPayload, request: Request):
    user_id, role = _require_driver_or_admin(request)
    try:
        trip_oid = ObjectId(payload.tripId)
    except Exception:
        trip_oid = None

    trip_filter = {"_id": trip_oid} if trip_oid else {"_id": payload.tripId}
    trip = await db.trips.find_one(trip_filter)

    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Trip not found",
        )

    clear_event = {
        "type": "manual-clear",
        "trigger": "dashboard",
        "reason": payload.reason or "Manual emergency cleared",
        "at": datetime.utcnow().isoformat(),
    }

    await db.trips.update_one(
        {"_id": trip.get("_id")},
        {
            "$set": {
                "emergencyActive": False,
                "emergencyLastReason": clear_event["reason"],
                "emergencyLastAlertAt": clear_event["at"],
            },
            "$push": {"emergencyEvents": {"$each": [clear_event], "$slice": -30}},
        },
    )
    await _release_trip_corridor_resources(str(trip.get("_id")))
    await _sync_ambulance_availability(trip.get("ambulanceNumber"), "On Trip")

    return {
        "status": "MANUAL_ALERT_CLEARED",
        "tripId": payload.tripId,
        "reason": clear_event["reason"],
        "controllerCommand": {
            "type": "GREEN_CORRIDOR_CANCEL",
            "tripId": payload.tripId,
            "priority": "NORMAL",
        },
    }


def _is_hardware_token_valid(token: Optional[str]) -> bool:
    if not token:
        return False

    single = (os.getenv("HARDWARE_DEVICE_TOKEN") or "").strip()
    if single and token == single:
        return True

    token_list = os.getenv("HARDWARE_DEVICE_TOKENS", "")
    if token_list:
        allowed = [item.strip() for item in token_list.split(",") if item.strip()]
        return token in allowed

    return False


@router.post("/hardware-button", summary="Hardware Emergency Button")
async def hardware_button(payload: HardwareButtonPayload, request: Request, x_device_token: Optional[str] = Header(default=None)):
    # Hardware button can be called by device directly or by admin
    if hasattr(request.state, 'user_id'):
        # User is authenticated
        _require_driver_or_admin(request)
    elif not _is_hardware_token_valid(x_device_token):
        # No user auth, must have valid device token
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid device token",
        )

    try:
        trip_oid = ObjectId(payload.tripId)
    except Exception:
        trip_oid = None

    trip_filter = {"_id": trip_oid} if trip_oid else {"_id": payload.tripId}
    trip = await db.trips.find_one({**trip_filter, "status": "ACTIVE"})

    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active trip not found",
        )

    pressed_at_iso = datetime.utcnow().isoformat()
    if payload.pressedAt is not None:
        try:
            pressed_at_iso = datetime.utcfromtimestamp(payload.pressedAt / 1000.0).isoformat()
        except Exception:
            pressed_at_iso = datetime.utcnow().isoformat()

    event = {
        "type": "hardware",
        "trigger": "physical-button",
        "deviceId": payload.deviceId,
        "reason": payload.reason or "Hardware emergency button pressed",
        "latitude": payload.latitude,
        "longitude": payload.longitude,
        "at": pressed_at_iso,
    }

    await db.trips.update_one(
        {"_id": trip.get("_id")},
        {
            "$set": {
                "emergencyActive": True,
                "emergencyLastAlertAt": event["at"],
                "emergencyLastReason": event["reason"],
                "emergencyLastDeviceId": payload.deviceId,
            },
            "$push": {"emergencyEvents": {"$each": [event], "$slice": -30}},
        },
    )

    return {
        "status": "HARDWARE_ALERT_RECORDED",
        "tripId": payload.tripId,
        "deviceId": payload.deviceId,
        "reason": event["reason"],
        "controllerCommand": {
            "type": "GREEN_CORRIDOR_REQUEST",
            "tripId": payload.tripId,
            "priority": "CRITICAL",
            "greenDurationSec": 45,
        },
    }


@router.post("/route-switch", summary="Record Route Switch")
async def route_switch(payload: RouteSwitchPayload, request: Request):
    user_id, role = _require_driver_or_admin(request)
    try:
        trip_oid = ObjectId(payload.tripId)
    except Exception:
        trip_oid = None

    trip_filter = {"_id": trip_oid} if trip_oid else {"_id": payload.tripId}
    trip = await db.trips.find_one(trip_filter)

    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Trip not found",
        )

    route = dict(trip.get("route") or {})
    existing_events = route.get("switchEvents")
    if not isinstance(existing_events, list):
        existing_events = []

    switched_at = datetime.utcnow()
    event = {
        "switchedAt": switched_at.isoformat(),
        "reason": payload.reason or "Heavy traffic",
        "fromRouteLabel": payload.fromRouteLabel,
        "toRouteLabel": payload.toRouteLabel,
        "fromEtaMin": payload.fromEtaMin,
        "toEtaMin": payload.toEtaMin,
        "trafficLevel": payload.trafficLevel,
        "redSignals": payload.redSignals,
    }

    existing_events.append(event)
    switch_count = int(route.get("switchCount") or 0) + 1

    route["switchEvents"] = existing_events[-20:]
    route["switchCount"] = switch_count
    route["lastSwitchReason"] = event["reason"]
    route["lastSwitchFrom"] = payload.fromRouteLabel
    route["lastSwitchTo"] = payload.toRouteLabel
    route["lastSwitchedAt"] = event["switchedAt"]

    if payload.toEtaMin is not None:
        route["etaMin"] = payload.toEtaMin
    if payload.distanceKm is not None:
        route["distanceKm"] = payload.distanceKm

    if payload.toRouteLabel:
        route["note"] = f"Rerouted to {payload.toRouteLabel}: {event['reason']}"

    valid_new_coords = (
        isinstance(payload.newRouteCoordinates, list)
        and len(payload.newRouteCoordinates) >= 2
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
            for pt in payload.newRouteCoordinates
        )
    )

    update_fields: dict = {"route": route, "updatedAt": switched_at}
    if valid_new_coords:
        update_fields["routeCoordinates"] = payload.newRouteCoordinates
        update_fields["approvedRouteCoordinates"] = payload.newRouteCoordinates
        if not trip.get("originalRouteCoordinates") and trip.get("routeCoordinates"):
            update_fields["originalRouteCoordinates"] = trip.get("routeCoordinates")
        update_fields["activeRouteType"] = "REROUTED"
        if payload.toEtaMin is not None:
            update_fields["remainingEtaMin"] = payload.toEtaMin
        if payload.distanceKm is not None:
            update_fields["remainingDistanceKm"] = payload.distanceKm

    await db.trips.update_one(
        {"_id": trip.get("_id")},
        {"$set": update_fields},
    )

    if valid_new_coords:
        try:
            await CorridorIntelligenceService.handle_route_deviation(payload.tripId, payload.newRouteCoordinates)
            await CorridorIntelligenceService.refresh_predictive_priorities()
        except Exception:
            pass

    try:
        import asyncio
        from app.services.route_management_service import RouteManagementService
        asyncio.create_task(RouteManagementService.coordinate_active_routes(trigger_trip_id=payload.tripId))
    except Exception:
        pass

    try:
        await broadcaster.broadcast("ambulance:route_changed", {
            "tripId": payload.tripId,
            "reason": event["reason"],
            "fromRouteLabel": payload.fromRouteLabel,
            "toRouteLabel": payload.toRouteLabel,
            "fromEtaMin": payload.fromEtaMin,
            "toEtaMin": payload.toEtaMin,
            "trafficLevel": payload.trafficLevel,
            "redSignals": payload.redSignals,
            "switchedAt": event["switchedAt"],
            "ambulanceNumber": trip.get("ambulanceNumber"),
            "hospitalName": trip.get("hospitalName"),
            "newRouteCoordinates": payload.newRouteCoordinates,
            "distanceKm": payload.distanceKm,
        }, target_trip_id=payload.tripId)
    except Exception as e:
        print(f"Broadcast route_changed error: {e}")

    return {
        "status": "Route switch recorded",
        "tripId": payload.tripId,
        "hospitalName": trip.get("hospitalName"),
        "switchCount": switch_count,
        "lastSwitchedAt": route.get("lastSwitchedAt"),
    }


@router.post("/change-hospital", summary="Independently Change Single Trip Destination Hospital")
async def change_trip_hospital(payload: HospitalChangePayload, request: Request):
    """
    Changes the hospital destination and route ONLY for `payload.tripId`.
    Never modifies, cancels, or overrides any other simultaneously active trip.
    """
    user_id, role = _require_driver_or_admin(request)
    try:
        trip_oid = ObjectId(payload.tripId)
    except Exception:
        trip_oid = None

    trip_filter = {"_id": trip_oid} if trip_oid else {"_id": payload.tripId}
    trip = await db.trips.find_one(trip_filter)
    if not trip:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trip not found")
    if trip.get("status") != "ACTIVE":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Trip is no longer active")

    if role == "driver":
        trip_driver_id = str(trip.get("driverId") or "")
        trip_driver_code = str(trip.get("driverCode") or "")
        if trip_driver_id != str(user_id) and trip_driver_code != str(user_id):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to modify another driver's trip")

    now = datetime.utcnow()
    update_doc: dict = {
        "hospitalId": payload.hospitalId,
        "hospitalName": payload.hospitalName,
        "hospitalAddress": payload.hospitalAddress,
        "destination": payload.destination,
        "updatedAt": now,
    }
    if payload.route is not None:
        update_doc["route"] = payload.route
        if payload.route.get("distanceKm") is not None:
            update_doc["remainingDistanceKm"] = payload.route.get("distanceKm")
        if payload.route.get("etaMin") is not None:
            update_doc["remainingEtaMin"] = payload.route.get("etaMin")
    if payload.routeCoordinates and isinstance(payload.routeCoordinates, list):
        update_doc["routeCoordinates"] = payload.routeCoordinates
        update_doc["approvedRouteCoordinates"] = payload.routeCoordinates
        update_doc["originalRouteCoordinates"] = payload.routeCoordinates
        update_doc["activeRouteType"] = "PRIMARY"

    changed = await db.trips.update_one({"_id": trip.get("_id"), "status": "ACTIVE"}, {"$set": update_doc})
    if not changed.matched_count:
        raise HTTPException(status_code=409, detail="Trip is no longer active")

    if payload.routeCoordinates and isinstance(payload.routeCoordinates, list):
        try:
            await CorridorIntelligenceService.handle_route_deviation(payload.tripId, payload.routeCoordinates)
        except Exception:
            pass

    # Re-evaluate route geometry cleanly without cancelling any other ambulance
    try:
        import asyncio
        from app.services.route_management_service import RouteManagementService
        asyncio.create_task(RouteManagementService.coordinate_active_routes(trigger_trip_id=payload.tripId))
    except Exception:
        pass

    try:
        await broadcaster.broadcast("ambulance:destination_change_approved", {
            "tripId": payload.tripId,
            "ambulanceNumber": trip.get("ambulanceNumber"),
            "hospitalId": payload.hospitalId,
            "hospitalName": payload.hospitalName,
            "destinationLat": payload.destination.get("latitude"),
            "destinationLng": payload.destination.get("longitude"),
            "routeCoordinates": payload.routeCoordinates,
            "decidedAt": now.isoformat(),
        }, target_trip_id=payload.tripId)
    except Exception as e:
        print(f"Broadcast change-hospital error: {e}")

    updated = await db.trips.find_one({"_id": trip.get("_id")})
    return {"success": True, "trip": doc_to_dict(updated) if isinstance(updated, dict) else {"id": payload.tripId, **update_doc}}


@router.get("/route-conflicts", summary="Analyze Active Multi-Ambulance Route Geometry Conflicts")
async def get_active_route_conflicts(request: Request):
    _require_auth(request)
    from app.services.route_management_service import RouteManagementService
    conflicts = await RouteManagementService.coordinate_active_routes()
    return {"count": len(conflicts), "conflicts": conflicts}


@router.get("/check-heartbeat/{trip_id}", summary="Check GPS Heartbeat")
async def check_heartbeat(trip_id: str, request: Request):
    user_id, role = _require_auth(request)
    latest = await db.trip_locations.find_one({"tripId": trip_id}, sort=[("timestamp", -1)])
    if not latest:
        return {
            "healthy": False,
            "status": "NO_UPDATES",
            "message": "No location updates received yet",
        }

    age_ms = int(datetime.utcnow().timestamp() * 1000) - int(latest.get("timestamp", 0))
    return {
        "healthy": age_ms <= 15000,
        "status": "OK" if age_ms <= 15000 else "STALE",
        "lastUpdateAgeMs": age_ms,
    }


@router.get("/status/{trip_id}", summary="Get Trip Status")
async def get_trip_status(trip_id: str, request: Request):
    user_id, role = _require_auth(request)
    try:
        oid = ObjectId(trip_id)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid trip ID format",
        )

    trip = await db.trips.find_one({"_id": oid})
    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Trip not found",
        )

    return doc_to_dict(trip)


@router.get("/history", summary="Trip History")
async def get_trip_history(request: Request):
    user_id, role = _require_auth(request)
    query = {}
    if role == "driver":
        drv_doc = await db.drivers.find_one({"_id": ObjectId(user_id)}) if ObjectId.is_valid(str(user_id)) else None
        d_code = drv_doc.get("driverId") if drv_doc else None
        clauses = [{"driverId": str(user_id)}]
        if d_code:
            clauses.extend([{"driverId": d_code}, {"driverCode": d_code}])
        query["$or"] = clauses

    trips = await db.trips.find(query).sort("startedAt", -1).limit(50).to_list(length=50)
    return [doc_to_dict(t) for t in trips]


# ─── Misuse & Violation Monitoring Endpoints ─────────────────────────────────

@router.post("/driver-explanation", summary="Submit Driver Explanation for Deviation or Stop")
async def submit_driver_explanation(payload: DriverExplanationPayload, request: Request):
    user_id, role = _require_driver_or_admin(request)
    now = datetime.utcnow()

    trip = await db.trips.find_one({"$or": [{"_id": ObjectId(payload.tripId) if ObjectId.is_valid(payload.tripId) else None}, {"id": payload.tripId}]})
    if not trip:
        raise HTTPException(status_code=404, detail="Trip not found")

    explanation_doc = {
        "reasonCategory": payload.reasonCategory,
        "explanationText": payload.explanationText.strip(),
        "submittedAt": now,
        "submittedBy": str(user_id),
        "status": "SUBMITTED"
    }

    # Update active violations for this trip
    vio_query = {"tripId": payload.tripId, "resolved": False}
    if payload.incidentId:
        vio_query["incidentId"] = payload.incidentId

    await db.ambulance_violations.update_many(
        vio_query,
        {"$set": {
            "driverExplanation": explanation_doc,
            "tmcVerification.status": "EXPLANATION_SUBMITTED",
            "updatedAt": now
        }}
    )

    # Attach explanation to trip
    await db.trips.update_one(
        {"_id": trip["_id"]},
        {"$set": {"currentExplanation": explanation_doc, "updatedAt": now}}
    )

    # Audit log
    await db.audit_logs.insert_one({
        "module": "Ambulance Monitoring",
        "action": "DRIVER_EXPLANATION",
        "tripId": payload.tripId,
        "driverName": trip.get("driverName"),
        "ambulanceNumber": trip.get("ambulanceNumber"),
        "category": payload.reasonCategory,
        "explanation": payload.explanationText,
        "timestamp": now,
    })

    # Broadcast event to TMC and MO
    broadcast_data = {
        "tripId": payload.tripId,
        "incidentId": payload.incidentId,
        "ambulanceNumber": trip.get("ambulanceNumber"),
        "driverName": trip.get("driverName"),
        "reasonCategory": payload.reasonCategory,
        "explanationText": payload.explanationText,
        "submittedAt": now.isoformat(),
    }
    try:
        await broadcaster.broadcast("ambulance:driver_explanation_submitted", broadcast_data, target_trip_id=payload.tripId)
    except Exception as e:
        logger.error("Failed to broadcast driver explanation: %s", e)

    return {"message": "Explanation submitted successfully", "status": "SUBMITTED"}


@router.post("/request-destination-change", summary="Driver Requests Destination Hospital Change")
async def request_destination_change(payload: DestinationChangeRequestPayload, request: Request):
    user_id, role = _require_driver_or_admin(request)
    now = datetime.utcnow()

    trip = await db.trips.find_one({"$or": [{"_id": ObjectId(payload.tripId) if ObjectId.is_valid(payload.tripId) else None}, {"id": payload.tripId}]})
    if not trip:
        raise HTTPException(status_code=404, detail="Trip not found")

    if role == "driver" and str(user_id) not in {str(trip.get("driverId")), str(trip.get("driverCode"))}:
        raise HTTPException(status_code=403, detail="Not your trip")
    new_hosp = await db.hospitals.find_one({"$or": [
        {"_id": ObjectId(payload.newHospitalId) if ObjectId.is_valid(payload.newHospitalId) else None},
        {"id": payload.newHospitalId},
        {"name": payload.newHospitalName or payload.newHospitalId}
    ]})
    if not new_hosp:
        raise HTTPException(status_code=404, detail="Target hospital not found in verified registry")

    req_id = f"CHG-{now.strftime('%Y%m%d')}-{str(ObjectId())[-4:].upper()}"
    change_request = {
        "requestId": req_id,
        "requestedHospitalId": str(new_hosp.get("_id") or new_hosp.get("id")),
        "requestedHospitalName": new_hosp.get("name"),
        "requestedHospitalAddress": new_hosp.get("address"),
        "requestedHospitalLat": float(new_hosp.get("latitude")),
        "requestedHospitalLng": float(new_hosp.get("longitude")),
        "reason": payload.reason.strip(),
        "status": "PENDING_MO_APPROVAL",
        "requestedAt": now,
        "requestedBy": str(user_id),
    }

    requested = await db.trips.update_one(
        {"_id": trip["_id"], "status": "ACTIVE",
         "pendingDestinationChange.status": {"$ne": "PENDING_MO_APPROVAL"}},
        {"$push": {"destinationChangeRequests": change_request}, "$set": {"pendingDestinationChange": change_request, "updatedAt": now}}
    )
    if not requested.modified_count:
        raise HTTPException(status_code=409, detail="Trip inactive or a request is already pending")

    broadcast_data = {
        "tripId": payload.tripId,
        "requestId": req_id,
        "ambulanceNumber": trip.get("ambulanceNumber"),
        "driverName": trip.get("driverName"),
        "currentHospitalName": trip.get("hospitalName"),
        "requestedHospitalName": new_hosp.get("name"),
        "reason": payload.reason,
        "requestedAt": now.isoformat(),
    }
    try:
        await broadcaster.broadcast("ambulance:destination_change_requested", broadcast_data, target_trip_id=payload.tripId)
    except Exception as e:
        logger.error("Failed to broadcast destination change request: %s", e)

    return {"message": "Destination change requested", "changeRequest": change_request}


@router.post("/decide-destination-change", summary="Medical Officer Approves or Rejects Destination Change")
async def decide_destination_change(payload: DestinationChangeDecisionPayload, request: Request):
    user_id, role = _require_auth(request)
    if role not in {"medical-officer", "admin", "tmc-supervisor"}:
        raise HTTPException(status_code=403, detail="Medical Officer or Supervisor authorization required")

    now = datetime.utcnow()
    trip = await db.trips.find_one({"$or": [{"_id": ObjectId(payload.tripId) if ObjectId.is_valid(payload.tripId) else None}, {"id": payload.tripId}]})
    if not trip:
        raise HTTPException(status_code=404, detail="Trip not found")

    pending = trip.get("pendingDestinationChange")
    if not pending or pending.get("status") != "PENDING_MO_APPROVAL":
        raise HTTPException(status_code=400, detail="No pending destination change request found for this trip")

    if payload.requestId and pending.get("requestId") != payload.requestId:
        raise HTTPException(status_code=409, detail="Destination request has changed")

    decided_status = "APPROVED" if payload.approved else "REJECTED"
    notes = payload.notes or ("Clinically approved by MO" if payload.approved else "Destination change rejected")

    update_fields = {
        "pendingDestinationChange.status": decided_status,
        "pendingDestinationChange.decidedAt": now,
        "pendingDestinationChange.decidedBy": getattr(request.state, "name", None) or "Medical Officer",
        "pendingDestinationChange.decisionNotes": notes,
        "updatedAt": now
    }

    if payload.approved:
        # Update trip's destination hospital
        update_fields["hospitalId"] = pending["requestedHospitalId"]
        update_fields["hospitalName"] = pending["requestedHospitalName"]
        update_fields["hospitalAddress"] = pending.get("requestedHospitalAddress")
        update_fields["destination"] = {
            "latitude": pending["requestedHospitalLat"],
            "longitude": pending["requestedHospitalLng"],
        }
    result = await db.trips.update_one(
        {"_id": trip["_id"], "status": "ACTIVE",
         "pendingDestinationChange.requestId": pending.get("requestId"),
         "pendingDestinationChange.status": "PENDING_MO_APPROVAL"},
        {"$set": update_fields},
    )
    if not result.modified_count:
        raise HTTPException(status_code=409, detail="Trip or change request is no longer current")

    if payload.approved:
        # Mark unauthorized diversion alerts as resolved/excused
        await db.ambulance_violations.update_many(
            {"tripId": payload.tripId, "alertType": "UNAUTHORIZED_HOSPITAL_DIVERSION", "resolved": False},
            {"$set": {"resolved": True, "tmcVerification.status": "EXCUSED", "notes": f"Destination change approved: {notes}", "updatedAt": now}}
        )

    broadcast_event = "ambulance:destination_change_approved" if payload.approved else "ambulance:destination_change_rejected"
    broadcast_data = {
        "tripId": payload.tripId,
        "approved": payload.approved,
        "status": decided_status,
        "hospitalAddress": pending.get("requestedHospitalAddress") if payload.approved else trip.get("hospitalAddress"),
        "hospitalId": pending["requestedHospitalId"] if payload.approved else trip.get("hospitalId"),
        "hospitalName": pending["requestedHospitalName"] if payload.approved else trip.get("hospitalName"),
        "destinationLat": pending["requestedHospitalLat"] if payload.approved else None,
        "destinationLng": pending["requestedHospitalLng"] if payload.approved else None,
        "notes": notes,
        "decidedAt": now.isoformat(),
    }

    try:
        await broadcaster.broadcast(broadcast_event, broadcast_data, target_trip_id=payload.tripId)
    except Exception as e:
        logger.error("Failed to broadcast destination decision: %s", e)

    return {"message": f"Destination change request {decided_status}", "approved": payload.approved, "details": broadcast_data}


@router.get("/incidents", summary="List Active & Recent Ambulance Violations")
async def list_violations(request: Request, tripId: Optional[str] = None, severity: Optional[str] = None, alertType: Optional[str] = None, resolved: Optional[bool] = None, limit: int = 50):
    user_id, role = _require_auth(request)
    query = {}
    if tripId:
        query["tripId"] = tripId
    if severity:
        query["severity"] = severity.upper()
    if alertType:
        query["alertType"] = alertType
    if resolved is not None:
        query["resolved"] = resolved

    # Driver role only sees incidents for their own trips
    if role == "driver":
        query["driverId"] = str(user_id)

    violations = await db.ambulance_violations.find(query).sort("createdAt", -1).limit(min(limit, 200)).to_list(length=min(limit, 200))
    return [doc_to_dict(v) for v in violations]


@router.post("/incidents/{incident_id}/verify", summary="TMC Supervisor Verifies or Excuses Incident")
async def verify_violation(incident_id: str, payload: TmcIncidentVerifyPayload, request: Request):
    user_id, role = _require_auth(request)
    if role not in {"tmc-supervisor", "tmc-operator", "tmc", "admin"}:
        raise HTTPException(status_code=403, detail="TMC or Administrator verification privileges required")

    now = datetime.utcnow()
    verifier_name = getattr(request.state, "name", None) or getattr(request.state, "username", None) or "TMC Supervisor"

    violation = await db.ambulance_violations.find_one({"$or": [{"incidentId": incident_id}, {"_id": ObjectId(incident_id) if ObjectId.is_valid(incident_id) else None}]})
    if not violation:
        raise HTTPException(status_code=404, detail="Incident not found")

    new_status = payload.status.upper()
    is_resolved = new_status in {"EXCUSED", "RESOLVED", "FALSE_POSITIVE"}

    await db.ambulance_violations.update_one(
        {"_id": violation["_id"]},
        {"$set": {
            "tmcVerification": {
                "status": new_status,
                "verifiedBy": verifier_name,
                "verifiedAt": now,
                "notes": payload.notes or ""
            },
            "resolved": is_resolved,
            "updatedAt": now
        }}
    )

    # Log audit entry
    await db.audit_logs.insert_one({
        "module": "Ambulance Monitoring",
        "action": f"INCIDENT_{new_status}",
        "incidentId": incident_id,
        "tripId": violation.get("tripId"),
        "ambulanceNumber": violation.get("ambulanceNumber"),
        "verifier": verifier_name,
        "notes": payload.notes,
        "timestamp": now,
    })

    broadcast_event = "ambulance:incident_escalated" if new_status == "ESCALATED" else "ambulance:incident_verified"
    broadcast_data = {
        "incidentId": incident_id,
        "tripId": violation.get("tripId"),
        "ambulanceNumber": violation.get("ambulanceNumber"),
        "status": new_status,
        "verifiedBy": verifier_name,
        "notes": payload.notes,
        "resolved": is_resolved,
        "timestamp": now.isoformat()
    }

    try:
        await broadcaster.broadcast(broadcast_event, broadcast_data, target_trip_id=violation.get("tripId"))
    except Exception as e:
        logger.error("Failed to broadcast verification event: %s", e)

    return {"message": f"Incident updated to {new_status}", "incident": broadcast_data}
