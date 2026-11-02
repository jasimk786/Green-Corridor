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

from bson import ObjectId
from fastapi import APIRouter, Header, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.database.mongodb import db
from app.utils.serializers import doc_to_dict
from app.models.schemas import AuditLog, AuditSearchFilters, AuditLogCreate
from app.realtime.event_broadcaster import broadcaster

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


class LocationUpdatePayload(BaseModel):
    tripId: str = Field(..., description="Active trip ID")
    latitude: float = Field(..., description="Current latitude")
    longitude: float = Field(..., description="Current longitude")
    timestamp: Optional[int] = Field(None, description="GPS timestamp in milliseconds")
    gpsAccuracyM: Optional[float] = Field(None, description="GPS accuracy in meters")
    batteryLevel: Optional[float] = Field(None, description="Device battery percentage")
    signalType: Optional[str] = Field(None, description="Network signal type")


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

    # Auto-conclude any stale previous trips for this driver or ambulance so starting a trip never deadlocks
    clean_filters = []
    if driver:
        clean_filters.extend([{"driverId": str(driver.get("_id"))}, {"driverCode": str(driver.get("driverId", ""))}])
    if driver_id:
        clean_filters.append({"driverId": str(driver_id)})
    if ambulance_num and ambulance_num != "UNKNOWN":
        clean_filters.append({"ambulanceNumber": ambulance_num})

    if clean_filters:
        await db.trips.update_many(
            {"$or": clean_filters, "status": "ACTIVE"},
            {"$set": {
                "status": "COMPLETED",
                "completedAt": datetime.utcnow(),
                "completionReason": "SUPERSEDED_BY_NEW_TRIP",
                "emergencyActive": False,
                "updatedAt": datetime.utcnow()
            }}
        )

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

    return doc_to_dict(trip)


@router.post("/location-update", summary="Update Location")
@router.post("/location", summary="Update Location (alias)")
async def location_update(payload: LocationUpdatePayload, request: Request):
    user_id, role = _require_driver_or_admin(request)
    GEOFENCE_AUTO_END_KM = 0.12

    try:
        trip_oid = ObjectId(payload.tripId)
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid trip ID format")

    active_trip = await db.trips.find_one({"_id": trip_oid, "status": "ACTIVE"})
    if not active_trip:
        # Check if already ended
        ended = await db.trips.find_one({"_id": trip_oid})
        if ended:
            return {"status": "Trip completed", "autoEnded": True}
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active trip not found")

    doc = {
        "tripId": payload.tripId,
        "latitude": payload.latitude,
        "longitude": payload.longitude,
        "timestamp": payload.timestamp or int(datetime.utcnow().timestamp() * 1000),
        "gpsAccuracyM": payload.gpsAccuracyM,
        "batteryLevel": payload.batteryLevel,
        "signalType": payload.signalType,
    }
    await db.trip_locations.insert_one(doc)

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

        # Calculate distance travelled from start
        start_loc = active_trip.get("startLocation") or {}
        travelled_km = 0.0
        try:
            s_lat = float(start_loc.get("latitude"))
            s_lng = float(start_loc.get("longitude"))
            travelled_km = round(calculate_distance_km(s_lat, s_lng, payload.latitude, payload.longitude), 2)
        except Exception:
            travelled_km = 0.0

        # Calculate live speed from recent points
        recent_pts = await db.trip_locations.find({"tripId": payload.tripId}).sort("timestamp", -1).limit(3).to_list(length=3)
        live_speed_kmh = 0
        if len(recent_pts) >= 2:
            try:
                p1, p2 = recent_pts[0], recent_pts[1]
                t_diff_hr = abs(int(p1.get("timestamp", 0)) - int(p2.get("timestamp", 0))) / 3600000.0
                if t_diff_hr > 0.0001:
                    d_pts_km = calculate_distance_km(float(p1["latitude"]), float(p1["longitude"]), float(p2["latitude"]), float(p2["longitude"]))
                    calc_speed = int(d_pts_km / t_diff_hr)
                    if 0 < calc_speed < 150:
                        live_speed_kmh = calc_speed
            except Exception:
                live_speed_kmh = 0

        rem_eta_min = max(1, int(round((distance_to_destination_km / 35.0) * 60.0)))

        # Update lastLocation in trip
        await db.trips.update_one(
            {"_id": active_trip.get("_id")},
            {"$set": {
                "lastLocation": {
                    "latitude": payload.latitude,
                    "longitude": payload.longitude,
                    "timestamp": doc["timestamp"],
                    "speedKmh": live_speed_kmh,
                    "accuracyM": payload.gpsAccuracyM,
                },
                "distanceTravelledKm": travelled_km,
                "remainingDistanceKm": round(distance_to_destination_km, 2),
                "remainingEtaMin": rem_eta_min,
                "updatedAt": datetime.utcnow()
            }}
        )

        # Check hospital arrival geofence (120m)
        if distance_to_destination_km <= GEOFENCE_AUTO_END_KM:
            completed_now = datetime.utcnow()
            started_at = active_trip.get("startedAt")
            total_duration_min = 1
            if isinstance(started_at, datetime):
                total_duration_min = max(1, int((completed_now - started_at).total_seconds() / 60.0))

            await db.trips.update_one(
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
                            "timestamp": doc["timestamp"],
                        },
                    }
                },
            )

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

        # Broadcast live location update to TMC and MO
        try:
            await broadcaster.broadcast("ambulance:location_updated", {
                "tripId": payload.tripId,
                "latitude": payload.latitude,
                "longitude": payload.longitude,
                "speedKmh": live_speed_kmh,
                "distanceTravelledKm": travelled_km,
                "remainingDistanceKm": round(distance_to_destination_km, 2),
                "etaMin": rem_eta_min,
                "ambulanceNumber": active_trip.get("ambulanceNumber"),
                "driverName": active_trip.get("driverName"),
                "hospitalName": active_trip.get("hospitalName"),
                "destination": active_trip.get("destination"),
                "timestamp": doc["timestamp"],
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

    now = datetime.utcnow()
    started_at = trip.get("startedAt")
    total_duration_min = 1
    if isinstance(started_at, datetime):
        total_duration_min = max(1, int((now - started_at).total_seconds() / 60.0))

    await db.trips.update_one(
        {"_id": oid},
        {"$set": {
            "status": "COMPLETED",
            "completedAt": now,
            "emergencyActive": False,
            "completionReason": "MANUAL_END_BY_DRIVER",
            "totalDurationMin": total_duration_min,
            "updatedAt": now
        }},
    )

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

    res = await db.trips.update_one(
        query,
        {"$set": {"status": "CANCELLED", "completedAt": datetime.utcnow(), "emergencyActive": False}},
    )

    if res.modified_count == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Active trip not found or already completed/cancelled",
        )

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

    if payload.toRouteLabel:
        route["note"] = f"Rerouted to {payload.toRouteLabel}: {event['reason']}"

    await db.trips.update_one(
        {"_id": trip.get("_id")},
        {"$set": {"route": route}},
    )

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
        }, target_trip_id=payload.tripId)
    except Exception as e:
        print(f"Broadcast route_changed error: {e}")

    return {
        "status": "Route switch recorded",
        "switchCount": switch_count,
        "lastSwitchedAt": route.get("lastSwitchedAt"),
    }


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
