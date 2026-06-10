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
from fastapi import APIRouter, Header, HTTPException, status
from pydantic import BaseModel, Field

from app.database.mongodb import db
from app.utils.serializers import doc_to_dict

router = APIRouter(prefix="/api/trip", tags=["Trip Management"])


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
async def start_trip(payload: TripStartPayload):
    hospital = None
    hospital_name = payload.hospitalName or "Unknown Hospital"
    hospital_address = payload.hospitalAddress

    try:
        hospital = await db.hospitals.find_one({"_id": ObjectId(payload.hospitalId)})
        if hospital and not payload.hospitalName:
            hospital_name = hospital.get("name", "Unknown Hospital")
            hospital_address = hospital.get("address")
    except Exception:
        # Keep flow working even for non-ObjectId hospital IDs.
        hospital = await db.hospitals.find_one({"id": payload.hospitalId})
        if hospital and not payload.hospitalName:
            hospital_name = hospital.get("name", "Unknown Hospital")
            hospital_address = hospital.get("address")

    trip = {
        "hospitalId": payload.hospitalId,
        "hospitalName": hospital_name,
        "hospitalAddress": hospital_address,
        "startLocation": {
            "latitude": payload.latitude,
            "longitude": payload.longitude,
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
        "ambulanceNumber": payload.ambulanceNumber or "UNKNOWN",
        "driverId": payload.driverId,
        "driverName": payload.driverName or "Unknown Driver",
        "status": "ACTIVE",
        "startedAt": datetime.utcnow(),
    }

    res = await db.trips.insert_one(trip)
    trip["_id"] = res.inserted_id
    return doc_to_dict(trip)


@router.post("/location-update", summary="Update Location")
async def location_update(payload: LocationUpdatePayload):
    GEOFENCE_AUTO_END_KM = 0.12

    try:
        trip_oid = ObjectId(payload.tripId)
    except Exception:
        trip_oid = None

    trip_filter = {"_id": trip_oid} if trip_oid else {"_id": payload.tripId}
    active_trip = await db.trips.find_one({**trip_filter, "status": "ACTIVE"})

    if not active_trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active trip not found",
        )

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

        if distance_to_destination_km <= GEOFENCE_AUTO_END_KM:
            await db.trips.update_one(
                {"_id": active_trip.get("_id"), "status": "ACTIVE"},
                {
                    "$set": {
                        "status": "COMPLETED",
                        "completedAt": datetime.utcnow(),
                        "completionReason": "GEOFENCE_AUTO_END",
                        "emergencyActive": False,
                        "endLocation": {
                            "latitude": payload.latitude,
                            "longitude": payload.longitude,
                            "timestamp": doc["timestamp"],
                        },
                    }
                },
            )

            return {
                "status": "Trip auto-completed",
                "autoEnded": True,
                "message": "Reached hospital geofence",
                "distanceToDestinationKm": distance_to_destination_km,
            }

        return {
            "status": "Location updated",
            "distanceToDestinationKm": distance_to_destination_km,
        }

    return {"status": "Location updated"}


@router.post("/end", summary="End Trip")
async def end_trip(payload: TripEndPayload):
    try:
        oid = ObjectId(payload.tripId)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid trip ID format",
        )

    res = await db.trips.update_one(
        {"_id": oid},
        {"$set": {"status": "COMPLETED", "completedAt": datetime.utcnow(), "emergencyActive": False}},
    )

    if res.modified_count == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Trip not found",
        )

    return {"success": True, "message": "Trip ended"}


@router.post("/manual-alert", summary="Manual Alert")
async def manual_alert(payload: ManualAlertPayload):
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
async def manual_alert_clear(payload: ManualAlertClearPayload):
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
async def hardware_button(payload: HardwareButtonPayload, x_device_token: Optional[str] = Header(default=None)):
    if not _is_hardware_token_valid(x_device_token):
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
async def route_switch(payload: RouteSwitchPayload):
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

    return {
        "status": "Route switch recorded",
        "switchCount": switch_count,
        "lastSwitchedAt": route.get("lastSwitchedAt"),
    }


@router.get("/check-heartbeat/{trip_id}", summary="Check GPS Heartbeat")
async def check_heartbeat(trip_id: str):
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
async def get_trip_status(trip_id: str):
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
