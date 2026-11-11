from fastapi import APIRouter, HTTPException, status, Request
from app.users.user_service import get_pending_drivers, approve_driver, reject_driver, get_approved_drivers, disable_driver
from app.models.schemas import ApproveRejectSchema
from app.database.mongodb import db
from app.utils.serializers import doc_to_dict
from datetime import datetime
from math import atan2, cos, radians, sin, sqrt
from typing import Any, Dict, List, Optional
from bson import ObjectId

router = APIRouter(prefix="/api/admin")


def _require_admin(request: Request):
    if not getattr(request.state, "user_id", None):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    if getattr(request.state, "role", None) != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")


def _clamp(value: float, lower: float, upper: float) -> float:
    return max(lower, min(upper, value))


def _to_datetime(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        except Exception:
            return None
    return None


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
    if signal_count is not None and route_distance_km and route_distance_km > 0:
        return signal_count / route_distance_km
    return None


def _calculate_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return R * 2 * atan2(sqrt(a), sqrt(1 - a))


def _calculate_live_speed_kmh(points: List[Dict[str, Any]]) -> Optional[float]:
    if len(points) < 2:
        return None
    first, last = points[-1], points[0]
    try:
        dist = _calculate_distance_km(float(first["latitude"]), float(first["longitude"]), float(last["latitude"]), float(last["longitude"]))
        delta_ms = int(last["timestamp"]) - int(first["timestamp"])
    except (TypeError, ValueError, KeyError):
        return None
    if delta_ms <= 0 or dist < 0.08:
        return None
    speed = dist / (delta_ms / 3_600_000)
    if speed <= 1 or speed > 160:
        return None
    return min(speed, 95.0)


def _build_historical_trip_samples(trips: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    samples = []
    for trip in trips:
        started_at = _to_datetime(trip.get("startedAt"))
        completed_at = _to_datetime(trip.get("completedAt"))
        if not started_at or not completed_at:
            continue
        duration_min = (completed_at - started_at).total_seconds() / 60.0
        if duration_min <= 0.5 or duration_min > 600:
            continue
        route = trip.get("route") or {}
        try:
            dist = float(route.get("distanceKm"))
        except (TypeError, ValueError):
            continue
        if not dist or dist <= 0.1:
            continue
        speed = dist / (duration_min / 60.0)
        if speed < 5 or speed > 120:
            continue
        samples.append({
            "distanceKm": dist,
            "durationMin": duration_min,
            "speedKmh": speed,
            "hour": started_at.hour,
            "hospitalName": (trip.get("hospitalName") or "").strip().lower(),
            "signalDensityPerKm": _extract_signal_density_per_km(route, dist),
        })
    return samples


def _predict_eta(*, remaining_distance_km, route_distance_km, signal_density_per_km, hospital_name, live_speed_kmh, current_hour, historical_samples):
    fallback = 35.0
    if not remaining_distance_km or remaining_distance_km <= 0:
        return {"etaMin": None, "confidence": 0.25, "historicalSpeedKmh": None, "liveSpeedKmh": live_speed_kmh, "blendedSpeedKmh": None, "timeOfDayFactor": 1.0, "sampleCount": 0, "source": "insufficient-distance"}

    target = route_distance_km if route_distance_km and route_distance_km > 0 else remaining_distance_km
    norm_hospital = (hospital_name or "").strip().lower()
    ws, wv = [], []

    for s in historical_samples:
        sd, ss = s.get("distanceKm"), s.get("speedKmh")
        if not isinstance(sd, (int, float)) or not isinstance(ss, (int, float)):
            continue
        dw = 1 / (1 + abs(sd - target) / max(0.5, target))
        hw = 1.2 if norm_hospital and s.get("hospitalName") == norm_hospital else 1.0
        den_w = 1.0
        if signal_density_per_km is not None and isinstance(s.get("signalDensityPerKm"), (int, float)):
            den_w = 1 / (1 + abs(s["signalDensityPerKm"] - signal_density_per_km))
        w = dw * hw * den_w
        ws.append(ss * w)
        wv.append(w)

    hist_speed = sum(ws) / sum(wv) if wv and sum(wv) > 0 else None
    sample_count = len(wv)

    global_speeds = [s["speedKmh"] for s in historical_samples if isinstance(s.get("speedKmh"), (int, float))]
    hour_speeds = [s["speedKmh"] for s in historical_samples if isinstance(s.get("speedKmh"), (int, float)) and s.get("hour") == current_hour]
    tod = 1.0
    if global_speeds and hour_speeds:
        ga = sum(global_speeds) / len(global_speeds)
        ha = sum(hour_speeds) / len(hour_speeds)
        if ga > 0:
            tod = _clamp(ha / ga, 0.75, 1.25)

    hist_comp = hist_speed * tod if hist_speed else fallback
    lw = 0.35 if live_speed_kmh else 0.0
    hw2 = 0.55 if hist_speed else 0.25
    fw = 0.10 if hist_speed else 0.75
    denom = lw + hw2 + fw
    blended = ((live_speed_kmh or 0) * lw + hist_comp * hw2 + fallback * fw) / max(denom, 0.01)

    if signal_density_per_km is not None:
        blended *= _clamp(1.0 - min(0.35, signal_density_per_km * 0.03), 0.65, 1.0)

    blended = _clamp(blended, 8.0, 90.0)
    eta = max(1.0, (remaining_distance_km / blended) * 60.0)
    conf = 0.45 + (0.2 if sample_count >= 15 else 0.1 if sample_count >= 5 else 0) + (0.2 if live_speed_kmh else 0) + (0.1 if signal_density_per_km else 0)

    return {"etaMin": eta, "confidence": round(_clamp(conf, 0.25, 0.95), 2), "historicalSpeedKmh": hist_speed, "liveSpeedKmh": live_speed_kmh, "blendedSpeedKmh": blended, "timeOfDayFactor": tod, "sampleCount": sample_count, "source": "hybrid-predictive-model"}


@router.get("/pending-drivers")
async def pending_drivers(request: Request):
    _require_admin(request)
    return await get_pending_drivers()


@router.post("/approve-driver")
async def approve_driver_endpoint(payload: ApproveRejectSchema, request: Request):
    _require_admin(request)
    result = await approve_driver(payload.driverId)
    if not result:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Driver not found")
    return {"message": "Driver approved", **result}


@router.post("/reject-driver")
async def reject_driver_endpoint(payload: ApproveRejectSchema, request: Request):
    _require_admin(request)
    ok = await reject_driver(payload.driverId)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Driver not found")
    return {"message": "Driver rejected"}


@router.get("/approved-drivers")
async def approved_drivers(request: Request):
    _require_admin(request)
    return await get_approved_drivers()


@router.post("/disable-driver")
async def disable_driver_endpoint(payload: ApproveRejectSchema, request: Request):
    _require_admin(request)
    ok = await disable_driver(payload.driverId)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Driver not found")
    return {"message": "Driver disabled"}


@router.get("/trip-logs")
async def trip_logs(request: Request):
    _require_admin(request)
    ACTIVE_FRESHNESS_MS = 180_000
    now_ms = int(datetime.utcnow().timestamp() * 1000)
    docs = await db.trips.find().sort("startedAt", -1).limit(100).to_list(length=100)
    result = []
    for doc in docs:
        item = doc_to_dict(doc)
        trip_id = item.get("id")
        latest_loc = await db.trip_locations.find_one({"tripId": str(trip_id)}, sort=[("timestamp", -1)]) if trip_id else None
        last_update = None
        try:
            raw_ts = (latest_loc or {}).get("timestamp")
            if raw_ts is not None:
                last_update = int(raw_ts)
        except (TypeError, ValueError):
            pass
        started_at_ms = None
        started_at = item.get("startedAt")
        if isinstance(started_at, str):
            try:
                started_at_ms = int(datetime.fromisoformat(started_at.replace("Z", "+00:00")).timestamp() * 1000)
            except Exception:
                pass
        if str(item.get("status") or "").upper() == "ACTIVE":
            effective_ts = last_update if last_update is not None else started_at_ms
            stale = effective_ts is None or (now_ms - effective_ts > ACTIVE_FRESHNESS_MS)
            item["status"] = "COMPLETED" if stale else "ACTIVE"
            item["staleActive"] = stale
            if stale and not item.get("completedAt"):
                item["completedAt"] = datetime.utcnow().isoformat()
        item["lastUpdate"] = last_update
        result.append(item)
    return result


@router.get("/live-ambulances")
async def live_ambulances(request: Request):
    if not getattr(request.state, "user_id", None):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    role = getattr(request.state, "role", None)
    if role not in ["admin", "tmc-operator", "tmc-supervisor", "medical-officer"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    LIVE_TIMEOUT_MS = 90_000
    START_GRACE_MS = 180_000
    now_ms = int(datetime.utcnow().timestamp() * 1000)

    trips = await db.trips.find({"status": "ACTIVE"}).to_list(length=100)
    completed_trips = await db.trips.find({"status": "COMPLETED"}).sort("completedAt", -1).limit(500).to_list(length=500)
    historical_samples = _build_historical_trip_samples(completed_trips)
    deduped = {}

    for t in trips:
        driver_id = t.get("driverId")
        driver = None
        if driver_id:
            try:
                driver = await db.users.find_one({"_id": ObjectId(driver_id)})
                driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
            except Exception:
                driver = await db.users.find_one({"_id": driver_id})
                driver = await db.drivers.find_one({"_id": driver_id})

        loc = await db.trip_locations.find_one({"tripId": str(t["_id"])}, sort=[("timestamp", -1)])
        if not loc and t.get("startLocation"):
            sl = t["startLocation"]
            loc = {"latitude": sl.get("latitude"), "longitude": sl.get("longitude"), "timestamp": None}

        try:
            lat = float(loc["latitude"]) if loc and loc.get("latitude") is not None else None
            lng = float(loc["longitude"]) if loc and loc.get("longitude") is not None else None
        except (TypeError, ValueError):
            lat = lng = None

        started_at = t.get("startedAt")
        started_at_ms = None
        if isinstance(started_at, datetime):
            started_at_ms = int(started_at.timestamp() * 1000)
        elif isinstance(started_at, str):
            try:
                started_at_ms = int(datetime.fromisoformat(started_at.replace("Z", "+00:00")).timestamp() * 1000)
            except Exception:
                pass

        raw_ts = (loc or {}).get("timestamp")
        last_update_ms = None
        try:
            if raw_ts is not None:
                last_update_ms = int(raw_ts)
        except (TypeError, ValueError):
            pass

        effective_ts = last_update_ms if last_update_ms is not None else started_at_ms
        if effective_ts is None:
            continue
        freshness = LIVE_TIMEOUT_MS if last_update_ms is not None else START_GRACE_MS
        if now_ms - effective_ts > freshness:
            continue
        if lat is None or lng is None:
            continue

        driver_payload = doc_to_dict(driver) if driver else {"id": str(driver_id) if driver_id else "unknown", "name": t.get("driverName", "Unknown"), "ambulanceNumber": t.get("ambulanceNumber", "UNKNOWN")}
        amb_num = str(driver_payload.get("ambulanceNumber") or t.get("ambulanceNumber") or "UNKNOWN").strip().upper()
        if not driver_id and amb_num == "UNKNOWN":
            continue

        dedupe_key = str(t["_id"])
        dest = t.get("destination") or {}
        try:
            dest_lat = float(dest["latitude"]) if dest.get("latitude") is not None else None
            dest_lng = float(dest["longitude"]) if dest.get("longitude") is not None else None
        except (TypeError, ValueError):
            dest_lat = dest_lng = None

        raw_route = t.get("route") or {}
        try:
            route_dist = float(raw_route["distanceKm"]) if raw_route.get("distanceKm") is not None else None
        except (TypeError, ValueError):
            route_dist = None
        try:
            route_eta = float(raw_route["etaMin"]) if raw_route.get("etaMin") is not None else None
        except (TypeError, ValueError):
            route_eta = None

        sig_density = _extract_signal_density_per_km(raw_route, route_dist)
        cur_dist = _calculate_distance_km(lat, lng, dest_lat, dest_lng) if dest_lat and dest_lng else None
        recent_pts = await db.trip_locations.find({"tripId": str(t["_id"])}, sort=[("timestamp", -1)], limit=5).to_list(length=5)
        live_speed = _calculate_live_speed_kmh(recent_pts)
        pred = _predict_eta(remaining_distance_km=cur_dist, route_distance_km=route_dist, signal_density_per_km=sig_density, hospital_name=t.get("hospitalName"), live_speed_kmh=live_speed, current_hour=datetime.utcnow().hour, historical_samples=historical_samples)

        cur_eta = float(pred["etaMin"]) if pred.get("etaMin") else None
        if route_dist is None and dest_lat and dest_lng:
            route_dist = _calculate_distance_km(lat, lng, dest_lat, dest_lng)
        if route_eta is None and route_dist:
            route_eta = max(1.0, (route_dist / 35.0) * 60.0)

        eta_drift = (cur_eta - route_eta) if cur_eta and route_eta else None
        eta_status = "critical" if eta_drift and eta_drift > 5 else "warning" if eta_drift and eta_drift > 2 else "on-time"

        gps_age = max(0, int((now_ms - last_update_ms) / 1000)) if last_update_ms else None
        sig_type = (loc or {}).get("signalType") if loc else None
        sig_score = {"5g": 5, "4g": 4, "wifi": 4, "3g": 3, "2g": 2, "slow-2g": 1}.get(str(sig_type).lower(), 0) if sig_type else 0

        entry = {
            "tripId": str(t["_id"]),
            "sessionId": t.get("sessionId"),
            "ambulanceNumber": amb_num,
            "hospitalId": t.get("hospitalId"),
            "hospitalName": t.get("hospitalName"),
            "hospitalAddress": t.get("hospitalAddress"),
            "status": t.get("status"),
            "conflictResolution": t.get("conflictResolution"),
            "routeCoordinates": t.get("routeCoordinates") or t.get("approvedRouteCoordinates") or [],
            "originalRouteCoordinates": t.get("originalRouteCoordinates") or [],
            "movementMode": t.get("movementMode") or (t.get("lastLocation") or {}).get("movementMode") or "REAL_GPS",
            "heading": (loc or {}).get("heading") or (t.get("lastLocation") or {}).get("heading") or 0,
            "speedKmh": (loc or {}).get("speedKmh") or (t.get("lastLocation") or {}).get("speedKmh") or 0,
            "emergency_active": bool(t.get("emergencyActive")),
            "emergency_last_alert_at": t.get("emergencyLastAlertAt"),
            "emergency_last_reason": t.get("emergencyLastReason"),
            "emergency_last_device_id": t.get("emergencyLastDeviceId"),
            "startedAt": t.get("startedAt"),
            "lastUpdate": last_update_ms,
            "driver": driver_payload,
            "location": {"latitude": lat, "longitude": lng, "timestamp": raw_ts},
            "destination": {"latitude": dest_lat, "longitude": dest_lng},
            "route": {
                "distanceKm": route_dist, "etaMin": route_eta,
                "note": raw_route.get("note") or (f"Route to {t.get('hospitalName')}" if t.get("hospitalName") else None),
                "plannedEtaMin": route_eta, "currentEtaMin": cur_eta,
                "etaDriftMin": eta_drift, "etaDriftStatus": eta_status,
                "signalDensityPerKm": sig_density,
                "switchCount": raw_route.get("switchCount"),
                "lastSwitchReason": raw_route.get("lastSwitchReason"),
                "lastSwitchFrom": raw_route.get("lastSwitchFrom"),
                "lastSwitchTo": raw_route.get("lastSwitchTo"),
                "lastSwitchedAt": raw_route.get("lastSwitchedAt"),
                "switchEvents": raw_route.get("switchEvents", [])[-10:],
                "predictedEtaMin": pred.get("etaMin"),
                "predictionConfidence": pred.get("confidence"),
                "predictionModel": pred.get("source"),
                "predictionInputs": {"historicalSpeedKmh": pred.get("historicalSpeedKmh"), "liveSpeedKmh": pred.get("liveSpeedKmh"), "blendedSpeedKmh": pred.get("blendedSpeedKmh"), "timeOfDayFactor": pred.get("timeOfDayFactor"), "historySampleCount": pred.get("sampleCount")},
            },
            "health": {"gpsAgeSec": gps_age, "gpsAccuracyM": (loc or {}).get("gpsAccuracyM"), "batteryLevel": (loc or {}).get("batteryLevel"), "signalType": sig_type, "signalScore": sig_score, "isGpsStale": gps_age is not None and gps_age > 20},
            "_effectiveTs": effective_ts,
        }

        prev = deduped.get(dedupe_key)
        if not prev or prev.get("_effectiveTs", 0) < effective_ts:
            deduped[dedupe_key] = entry

    result = sorted(deduped.values(), key=lambda x: x.get("_effectiveTs", 0), reverse=True)
    for item in result:
        item.pop("_effectiveTs", None)
    return result
