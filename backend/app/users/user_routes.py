from fastapi import APIRouter, HTTPException, status
from app.users.user_service import get_pending_drivers, approve_driver, reject_driver, get_approved_drivers, disable_driver
from app.models.schemas import ApproveRejectSchema
from datetime import datetime
from math import atan2, cos, radians, sin, sqrt
from typing import Any, Dict, List, Optional

router = APIRouter(prefix="/api/admin")


def _to_datetime(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        except Exception:
            return None
    return None


def _to_timestamp_ms(value: Any) -> Optional[int]:
    dt = _to_datetime(value)
    if dt is None:
        return None
    return int(dt.timestamp() * 1000)


def _clamp(value: float, lower: float, upper: float) -> float:
    return max(lower, min(upper, value))


def _extract_signal_density_per_km(route: Dict[str, Any], route_distance_km: Optional[float]) -> Optional[float]:
    density = route.get("signalDensityPerKm")
    try:
        density = float(density) if density is not None else None
    except (TypeError, ValueError):
        density = None

    if density is not None and density >= 0:
        return density

    signal_count = route.get("signalCount")
    try:
        signal_count = int(signal_count) if signal_count is not None else None
    except (TypeError, ValueError):
        signal_count = None

    if signal_count is not None and route_distance_km is not None and route_distance_km > 0:
        return signal_count / route_distance_km

    return None


def _calculate_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_km = 6371
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    c = 2 * atan2(sqrt(a), sqrt(1 - a))
    return earth_radius_km * c


def _calculate_live_speed_kmh(location_points: List[Dict[str, Any]]) -> Optional[float]:
    if len(location_points) < 2:
        return None

    first = location_points[-1]
    last = location_points[0]

    try:
        first_lat = float(first.get("latitude"))
        first_lng = float(first.get("longitude"))
        last_lat = float(last.get("latitude"))
        last_lng = float(last.get("longitude"))
        first_ts = int(first.get("timestamp"))
        last_ts = int(last.get("timestamp"))
    except (TypeError, ValueError):
        return None

    delta_ms = last_ts - first_ts
    if delta_ms <= 0:
        return None

    distance_km = _calculate_distance_km(first_lat, first_lng, last_lat, last_lng)
    if distance_km < 0.08:
        # Ignore tiny movement windows that are often just GPS jitter.
        return None

    hours = delta_ms / 3_600_000
    if hours <= 0:
        return None

    speed = distance_km / hours
    if speed <= 1 or speed > 160:
        return None

    return min(speed, 95.0)


def _build_historical_trip_samples(trips: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    samples: List[Dict[str, Any]] = []

    for trip in trips:
        started_at = _to_datetime(trip.get("startedAt"))
        completed_at = _to_datetime(trip.get("completedAt"))
        if not started_at or not completed_at:
            continue

        duration_min = (completed_at - started_at).total_seconds() / 60.0
        if duration_min <= 0.5 or duration_min > 600:
            continue

        route = trip.get("route") or {}
        route_distance_km = route.get("distanceKm")
        try:
            route_distance_km = float(route_distance_km) if route_distance_km is not None else None
        except (TypeError, ValueError):
            route_distance_km = None

        if route_distance_km is None or route_distance_km <= 0.1:
            continue

        speed_kmh = route_distance_km / (duration_min / 60.0)
        if speed_kmh < 5 or speed_kmh > 120:
            continue

        signal_density = _extract_signal_density_per_km(route, route_distance_km)

        samples.append(
            {
                "distanceKm": route_distance_km,
                "durationMin": duration_min,
                "speedKmh": speed_kmh,
                "hour": started_at.hour,
                "hospitalName": (trip.get("hospitalName") or "").strip().lower(),
                "signalDensityPerKm": signal_density,
            }
        )

    return samples


def _predict_eta(
    *,
    remaining_distance_km: Optional[float],
    route_distance_km: Optional[float],
    signal_density_per_km: Optional[float],
    hospital_name: Optional[str],
    live_speed_kmh: Optional[float],
    current_hour: int,
    historical_samples: List[Dict[str, Any]],
) -> Dict[str, Any]:
    fallback_speed_kmh = 35.0

    if remaining_distance_km is None or remaining_distance_km <= 0:
        return {
            "etaMin": None,
            "confidence": 0.25,
            "historicalSpeedKmh": None,
            "liveSpeedKmh": live_speed_kmh,
            "blendedSpeedKmh": None,
            "timeOfDayFactor": 1.0,
            "sampleCount": 0,
            "source": "insufficient-distance",
        }

    target_distance = route_distance_km if route_distance_km and route_distance_km > 0 else remaining_distance_km
    normalized_hospital = (hospital_name or "").strip().lower()

    weighted_speeds: List[float] = []
    weighted_values: List[float] = []

    for sample in historical_samples:
        sample_distance = sample.get("distanceKm")
        sample_speed = sample.get("speedKmh")
        if not isinstance(sample_distance, (int, float)) or not isinstance(sample_speed, (int, float)):
            continue

        distance_gap = abs(sample_distance - target_distance)
        distance_weight = 1 / (1 + (distance_gap / max(0.5, target_distance)))

        hospital_weight = 1.2 if normalized_hospital and sample.get("hospitalName") == normalized_hospital else 1.0

        sample_density = sample.get("signalDensityPerKm")
        density_weight = 1.0
        if signal_density_per_km is not None and isinstance(sample_density, (int, float)):
            density_gap = abs(sample_density - signal_density_per_km)
            density_weight = 1 / (1 + density_gap)

        weight = distance_weight * hospital_weight * density_weight
        weighted_speeds.append(sample_speed * weight)
        weighted_values.append(weight)

    historical_speed_kmh = None
    sample_count = 0
    if weighted_values and sum(weighted_values) > 0:
        historical_speed_kmh = sum(weighted_speeds) / sum(weighted_values)
        sample_count = len(weighted_values)

    global_speeds = [s.get("speedKmh") for s in historical_samples if isinstance(s.get("speedKmh"), (int, float))]
    hour_speeds = [
        s.get("speedKmh")
        for s in historical_samples
        if isinstance(s.get("speedKmh"), (int, float)) and s.get("hour") == current_hour
    ]

    time_of_day_factor = 1.0
    if global_speeds and hour_speeds:
        global_avg = sum(global_speeds) / len(global_speeds)
        hour_avg = sum(hour_speeds) / len(hour_speeds)
        if global_avg > 0:
            time_of_day_factor = _clamp(hour_avg / global_avg, 0.75, 1.25)

    historical_component = (
        historical_speed_kmh * time_of_day_factor if historical_speed_kmh is not None else fallback_speed_kmh
    )

    live_weight = 0.35 if live_speed_kmh is not None else 0.0
    historical_weight = 0.55 if historical_speed_kmh is not None else 0.25
    fallback_weight = 0.10 if historical_speed_kmh is not None else 0.75
    denom = live_weight + historical_weight + fallback_weight

    blended_speed = (
        ((live_speed_kmh or 0) * live_weight)
        + (historical_component * historical_weight)
        + (fallback_speed_kmh * fallback_weight)
    ) / max(denom, 0.01)

    if signal_density_per_km is not None:
        # Higher traffic-signal density usually reduces progress speed on urban roads.
        signal_penalty = _clamp(1.0 - min(0.35, signal_density_per_km * 0.03), 0.65, 1.0)
        blended_speed *= signal_penalty

    blended_speed = _clamp(blended_speed, 8.0, 90.0)
    eta_min = max(1.0, (remaining_distance_km / blended_speed) * 60.0)

    confidence = 0.45
    if sample_count >= 15:
        confidence += 0.2
    elif sample_count >= 5:
        confidence += 0.1
    if live_speed_kmh is not None:
        confidence += 0.2
    if signal_density_per_km is not None:
        confidence += 0.1

    return {
        "etaMin": eta_min,
        "confidence": round(_clamp(confidence, 0.25, 0.95), 2),
        "historicalSpeedKmh": historical_speed_kmh,
        "liveSpeedKmh": live_speed_kmh,
        "blendedSpeedKmh": blended_speed,
        "timeOfDayFactor": time_of_day_factor,
        "sampleCount": sample_count,
        "source": "hybrid-predictive-model",
    }


@router.get("/pending-drivers")
async def pending_drivers():
    drivers = await get_pending_drivers()
    return drivers


@router.post("/approve-driver")
async def approve_driver_endpoint(payload: ApproveRejectSchema):
    ok = await approve_driver(payload.driverId)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Driver not found")
    return {"message": "Driver approved"}


@router.post("/reject-driver")
async def reject_driver_endpoint(payload: ApproveRejectSchema):
    ok = await reject_driver(payload.driverId)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Driver not found")
    return {"message": "Driver rejected"}


@router.get("/approved-drivers")
async def approved_drivers():
    drivers = await get_approved_drivers()
    return drivers


@router.post("/disable-driver")
async def disable_driver_endpoint(payload: ApproveRejectSchema):
    ok = await disable_driver(payload.driverId)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Driver not found")
    return {"message": "Driver disabled"}


@router.get("/trip-logs")
async def trip_logs():
    from app.database.mongodb import db
    from app.utils.serializers import doc_to_dict

    ACTIVE_FRESHNESS_MS = 180_000
    now_ms = int(datetime.utcnow().timestamp() * 1000)

    cursor = db.trips.find().sort("startedAt", -1).limit(100)
    docs = await cursor.to_list(length=100)

    result = []
    for doc in docs:
        item = doc_to_dict(doc)

        trip_id = item.get("id")
        latest_loc = None
        if trip_id:
            latest_loc = await db.trip_locations.find_one({"tripId": str(trip_id)}, sort=[("timestamp", -1)])

        last_update = None
        try:
            raw_ts = (latest_loc or {}).get("timestamp")
            if raw_ts is not None:
                last_update = int(raw_ts)
        except (TypeError, ValueError):
            last_update = None

        started_at_ms = None
        started_at = item.get("startedAt")
        if isinstance(started_at, str):
            try:
                started_at_ms = int(datetime.fromisoformat(started_at.replace("Z", "+00:00")).timestamp() * 1000)
            except Exception:
                started_at_ms = None

        status_value = str(item.get("status") or "").upper()
        if status_value == "ACTIVE":
            effective_ts = last_update if last_update is not None else started_at_ms
            stale_active = effective_ts is None or (now_ms - effective_ts > ACTIVE_FRESHNESS_MS)
            if stale_active:
                item["status"] = "COMPLETED"
                item["staleActive"] = True
                if not item.get("completedAt"):
                    item["completedAt"] = datetime.utcnow().isoformat()
            else:
                item["status"] = "ACTIVE"
                item["staleActive"] = False

        item["lastUpdate"] = last_update
        result.append(item)

    return result


@router.get("/live-ambulances")
async def live_ambulances():
    from app.database.mongodb import db
    from app.utils.serializers import doc_to_dict
    from bson import ObjectId

    # Consider a trip live only if location has been updated recently.
    LIVE_UPDATE_TIMEOUT_MS = 90_000
    # Allow short grace period right after start before first GPS update arrives.
    START_GRACE_MS = 180_000
    now_ms = int(datetime.utcnow().timestamp() * 1000)

    # Get active trips with their latest location
    cursor = db.trips.find({"status": "ACTIVE"})
    trips = await cursor.to_list(length=100)

    completed_cursor = db.trips.find({"status": "COMPLETED"}).sort("completedAt", -1).limit(500)
    completed_trips = await completed_cursor.to_list(length=500)
    historical_samples = _build_historical_trip_samples(completed_trips)

    # Keep only the newest active trip per driver/ambulance.
    deduped = {}

    for t in trips:
        driver = None
        driver_id = t.get("driverId")
        if driver_id:
            try:
                driver = await db.users.find_one({"_id": ObjectId(driver_id)})
            except Exception:
                driver = await db.users.find_one({"_id": driver_id})

        loc = await db.trip_locations.find_one({"tripId": str(t.get("_id"))}, sort=[("timestamp", -1)])

        # If no location updates yet, fall back to trip start location
        if not loc and t.get("startLocation"):
            start = t.get("startLocation") or {}
            loc = {
                "latitude": start.get("latitude"),
                "longitude": start.get("longitude"),
                "timestamp": None,
            }

        latitude = loc.get("latitude") if loc else None
        longitude = loc.get("longitude") if loc else None

        try:
            latitude = float(latitude) if latitude is not None else None
            longitude = float(longitude) if longitude is not None else None
        except (TypeError, ValueError):
            latitude = None
            longitude = None

        started_at = t.get("startedAt")
        started_at_ms = None
        if isinstance(started_at, datetime):
            started_at_ms = int(started_at.timestamp() * 1000)
        elif isinstance(started_at, str):
            try:
                started_at_ms = int(datetime.fromisoformat(started_at.replace("Z", "+00:00")).timestamp() * 1000)
            except Exception:
                started_at_ms = None

        raw_timestamp = (loc or {}).get("timestamp") if loc else None
        last_update_ms = None
        try:
            if raw_timestamp is not None:
                last_update_ms = int(raw_timestamp)
        except (TypeError, ValueError):
            last_update_ms = None

        effective_ts = last_update_ms if last_update_ms is not None else started_at_ms
        if effective_ts is None:
            continue

        freshness_limit = LIVE_UPDATE_TIMEOUT_MS if last_update_ms is not None else START_GRACE_MS
        if now_ms - effective_ts > freshness_limit:
            continue

        location_payload = None
        if latitude is not None and longitude is not None:
            location_payload = {
                "latitude": latitude,
                "longitude": longitude,
                "timestamp": loc.get("timestamp") if loc else None,
            }

        if not location_payload:
            continue

        driver_payload = doc_to_dict(driver) if driver else {
            "id": str(driver_id) if driver_id else "unknown",
            "name": t.get("driverName", "Unknown Driver"),
            "ambulanceNumber": t.get("ambulanceNumber", "UNKNOWN"),
        }

        ambulance_number = driver_payload.get("ambulanceNumber") or t.get("ambulanceNumber") or "UNKNOWN"
        normalized_ambulance = str(ambulance_number).strip().upper()
        has_identity = bool(driver_id) or (normalized_ambulance and normalized_ambulance != "UNKNOWN")
        if not has_identity:
            # Skip legacy/stale active trips that cannot be tied to a real ambulance/driver.
            continue

        dedupe_key = str(driver_id) if driver_id else normalized_ambulance

        entry = {
            "tripId": str(t.get("_id")),
            "hospitalName": t.get("hospitalName"),
            "hospitalAddress": t.get("hospitalAddress"),
            "status": t.get("status"),
            "emergency_active": bool(t.get("emergencyActive")),
            "emergency_last_alert_at": t.get("emergencyLastAlertAt"),
            "emergency_last_reason": t.get("emergencyLastReason"),
            "emergency_last_device_id": t.get("emergencyLastDeviceId"),
            "startedAt": t.get("startedAt"),
            "lastUpdate": last_update_ms,
            "driver": driver_payload,
            "location": location_payload,
            "_effectiveTs": effective_ts,
        }

        destination = t.get("destination") or {}
        dest_lat = destination.get("latitude")
        dest_lng = destination.get("longitude")
        try:
            dest_lat = float(dest_lat) if dest_lat is not None else None
            dest_lng = float(dest_lng) if dest_lng is not None else None
        except (TypeError, ValueError):
            dest_lat = None
            dest_lng = None

        raw_route = t.get("route") or {}
        route_distance = raw_route.get("distanceKm")
        route_eta = raw_route.get("etaMin")
        route_note = raw_route.get("note")
        signal_density_per_km = _extract_signal_density_per_km(raw_route, route_distance)
        route_switch_count = raw_route.get("switchCount")
        route_last_switch_reason = raw_route.get("lastSwitchReason")
        route_last_switch_from = raw_route.get("lastSwitchFrom")
        route_last_switch_to = raw_route.get("lastSwitchTo")
        route_last_switched_at = raw_route.get("lastSwitchedAt")
        route_switch_events = raw_route.get("switchEvents") if isinstance(raw_route.get("switchEvents"), list) else []

        try:
            route_distance = float(route_distance) if route_distance is not None else None
        except (TypeError, ValueError):
            route_distance = None

        try:
            route_eta = float(route_eta) if route_eta is not None else None
        except (TypeError, ValueError):
            route_eta = None

        planned_eta_min = route_eta
        current_eta_min = None
        eta_drift_min = None
        eta_drift_status = "on-time"

        current_distance_to_destination = None
        if dest_lat is not None and dest_lng is not None:
            current_distance_to_destination = _calculate_distance_km(latitude, longitude, dest_lat, dest_lng)

        recent_points = await db.trip_locations.find(
            {"tripId": str(t.get("_id"))},
            sort=[("timestamp", -1)],
            limit=5,
        ).to_list(length=5)
        live_speed_kmh = _calculate_live_speed_kmh(recent_points)

        prediction = _predict_eta(
            remaining_distance_km=current_distance_to_destination,
            route_distance_km=route_distance,
            signal_density_per_km=signal_density_per_km,
            hospital_name=t.get("hospitalName"),
            live_speed_kmh=live_speed_kmh,
            current_hour=datetime.utcnow().hour,
            historical_samples=historical_samples,
        )

        predicted_eta_min = prediction.get("etaMin")
        if predicted_eta_min is not None:
            current_eta_min = float(predicted_eta_min)

        if route_distance is None and dest_lat is not None and dest_lng is not None:
            route_distance = _calculate_distance_km(latitude, longitude, dest_lat, dest_lng)

        if route_eta is None and route_distance is not None:
            route_eta = max(1.0, (route_distance / 35.0) * 60.0)

        if not route_note and t.get("hospitalName"):
            route_note = f"Route to {t.get('hospitalName')}"

        if planned_eta_min is not None and current_eta_min is not None:
            eta_drift_min = current_eta_min - planned_eta_min
            if eta_drift_min > 5:
                eta_drift_status = "critical"
            elif eta_drift_min > 2:
                eta_drift_status = "warning"

        signal_type = (loc or {}).get("signalType") if loc else None
        signal_score_map = {
            "5g": 5,
            "4g": 4,
            "wifi": 4,
            "3g": 3,
            "2g": 2,
            "slow-2g": 1,
            "unknown": 0,
        }
        signal_score = signal_score_map.get(str(signal_type).lower(), 0) if signal_type else 0
        gps_age_sec = max(0, int((now_ms - last_update_ms) / 1000)) if last_update_ms is not None else None
        is_gps_stale = gps_age_sec is not None and gps_age_sec > 20

        entry["route"] = {
            "distanceKm": route_distance,
            "etaMin": route_eta,
            "note": route_note,
            "plannedEtaMin": planned_eta_min,
            "currentEtaMin": current_eta_min,
            "etaDriftMin": eta_drift_min,
            "etaDriftStatus": eta_drift_status,
            "signalDensityPerKm": signal_density_per_km,
            "switchCount": route_switch_count,
            "lastSwitchReason": route_last_switch_reason,
            "lastSwitchFrom": route_last_switch_from,
            "lastSwitchTo": route_last_switch_to,
            "lastSwitchedAt": route_last_switched_at,
            "switchEvents": route_switch_events[-10:],
            "predictedEtaMin": predicted_eta_min,
            "predictionConfidence": prediction.get("confidence"),
            "predictionModel": prediction.get("source"),
            "predictionInputs": {
                "historicalSpeedKmh": prediction.get("historicalSpeedKmh"),
                "liveSpeedKmh": prediction.get("liveSpeedKmh"),
                "blendedSpeedKmh": prediction.get("blendedSpeedKmh"),
                "timeOfDayFactor": prediction.get("timeOfDayFactor"),
                "historySampleCount": prediction.get("sampleCount"),
            },
        }

        entry["health"] = {
            "gpsAgeSec": gps_age_sec,
            "gpsAccuracyM": (loc or {}).get("gpsAccuracyM") if loc else None,
            "batteryLevel": (loc or {}).get("batteryLevel") if loc else None,
            "signalType": signal_type,
            "signalScore": signal_score,
            "isGpsStale": is_gps_stale,
        }

        entry["destination"] = {
            "latitude": dest_lat,
            "longitude": dest_lng,
        }

        previous = deduped.get(dedupe_key)
        if not previous or previous.get("_effectiveTs", 0) < effective_ts:
            deduped[dedupe_key] = entry

    result = sorted(deduped.values(), key=lambda item: item.get("_effectiveTs", 0), reverse=True)
    for item in result:
        item.pop("_effectiveTs", None)

    return result
