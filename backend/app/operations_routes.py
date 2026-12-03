import asyncio
from datetime import datetime

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.database.mongodb import db
from app.utils.serializers import doc_to_dict

router = APIRouter(tags=["Operations"])


class SoftwareErrorReport(BaseModel):
    deviceId: str = Field(..., min_length=1, max_length=120)
    error: str = Field(..., min_length=1, max_length=2000)
    severity: str = Field(default="fault", max_length=30)


class SignalCreateSchema(BaseModel):
    id: str | None = None
    name: str
    location: str | None = None
    latitude: float
    longitude: float
    status: str = "GREEN"
    junctionId: str | None = None


class SignalStatusUpdate(BaseModel):
    status: str


def _require(request: Request, roles: set[str]) -> None:
    if not getattr(request.state, "user_id", None):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    raw = str(getattr(request.state, "role", "")).strip().lower()
    normalized = raw.replace("_", "-")

    expanded = set(roles)
    if "tmc-operator" in roles or "tmc-supervisor" in roles or "tmc" in roles:
        expanded.update({"tmc", "tmc-operator", "tmc_operator", "tmc-supervisor", "tmc_supervisor", "supervisor", "operator", "admin"})
    if "admin" in roles:
        expanded.add("admin")

    if raw not in expanded and normalized not in expanded:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")


@router.get("/api/tmc/signals")
async def tmc_signals(request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    device_docs = await db.devices.find({"type": {"$regex": "signal", "$options": "i"}}).sort("updatedAt", -1).to_list(length=500)
    
    seen_ids = set()
    result = []
    for d in device_docs:
        sig_id = str(d.get("id") or d.get("deviceId") or d.get("_id"))
        seen_ids.add(sig_id)
        result.append(doc_to_dict(d))

    # Also discover signals defined across junction approaches
    try:
        junction_docs = await db.junctions.find().to_list(length=200)
        for j in junction_docs:
            j_id = j.get("junction_id")
            j_name = j.get("name") or "Junction"
            j_area = j.get("area") or ""
            approaches = j.get("approaches") or {}
            for dir_key, app in approaches.items():
                if isinstance(app, dict):
                    sig_id = str(app.get("signal_id") or "")
                    if sig_id and sig_id not in seen_ids:
                        seen_ids.add(sig_id)
                        result.append({
                            "id": sig_id,
                            "deviceId": sig_id,
                            "name": f"{j_name} ({dir_key.title()} Approach)",
                            "location": j_area or j_name,
                            "latitude": app.get("latitude"),
                            "longitude": app.get("longitude"),
                            "status": "GREEN" if j.get("active", True) else "RED",
                            "junctionId": j_id,
                            "type": "signal",
                            "updatedAt": datetime.utcnow().isoformat(),
                        })
    except Exception:
        pass

    return result


@router.post("/api/tmc/signals")
async def create_signal(payload: SignalCreateSchema, request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    import secrets
    signal_id = (payload.id or "").strip() or f"SIG-{secrets.token_hex(3).upper()}"
    now = datetime.utcnow()
    doc = {
        "id": signal_id,
        "deviceId": signal_id,
        "name": payload.name.strip(),
        "type": "signal",
        "location": (payload.location or "").strip() or "Traffic Intersection",
        "latitude": payload.latitude,
        "longitude": payload.longitude,
        "status": payload.status.upper(),
        "junctionId": payload.junctionId,
        "createdAt": now,
        "updatedAt": now,
    }
    await db.devices.update_one(
        {"$or": [{"id": signal_id}, {"deviceId": signal_id}]},
        {"$set": doc},
        upsert=True
    )
    saved = await db.devices.find_one({"$or": [{"id": signal_id}, {"deviceId": signal_id}]})
    return doc_to_dict(saved)


@router.put("/api/tmc/signals/{signal_id}")
async def update_signal(signal_id: str, payload: SignalCreateSchema, request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    now = datetime.utcnow()
    update_data = {
        "name": payload.name.strip(),
        "location": (payload.location or "").strip(),
        "latitude": payload.latitude,
        "longitude": payload.longitude,
        "status": payload.status.upper(),
        "junctionId": payload.junctionId,
        "updatedAt": now,
    }
    await db.devices.update_one(
        {"$or": [{"id": signal_id}, {"deviceId": signal_id}]},
        {"$set": update_data},
        upsert=True
    )
    saved = await db.devices.find_one({"$or": [{"id": signal_id}, {"deviceId": signal_id}]})
    return doc_to_dict(saved)


@router.patch("/api/tmc/signals/{signal_id}/status")
async def update_signal_status(signal_id: str, payload: SignalStatusUpdate, request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    now = datetime.utcnow()
    status_val = payload.status.upper()
    res = await db.devices.update_one(
        {"$or": [{"id": signal_id}, {"deviceId": signal_id}]},
        {"$set": {"status": status_val, "updatedAt": now}}
    )
    if res.matched_count == 0:
        doc = {
            "id": signal_id,
            "deviceId": signal_id,
            "name": f"Signal {signal_id}",
            "type": "signal",
            "status": status_val,
            "updatedAt": now,
        }
        await db.devices.insert_one(doc)
    saved = await db.devices.find_one({"$or": [{"id": signal_id}, {"deviceId": signal_id}]})
    return doc_to_dict(saved)


@router.delete("/api/tmc/signals/{signal_id}")
async def delete_signal(signal_id: str, request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    await db.devices.delete_one({"$or": [{"id": signal_id}, {"deviceId": signal_id}]})
    return {"message": "Traffic signal deleted", "id": signal_id}


@router.get("/api/tmc/alerts")
async def tmc_alerts(request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    docs = await db.audit_logs.find({"module": {"$in": ["Emergency", "Alert"]}}).sort("timestamp", -1).to_list(length=500)
    return [doc_to_dict(doc) for doc in docs]


@router.get("/api/tmc/reports")
async def tmc_reports(request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    docs = await db.trips.find().sort("startedAt", -1).limit(500).to_list(length=500)
    return [doc_to_dict(doc) for doc in docs]


@router.get("/api/tmc/activity-log")
async def tmc_activity_log(request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    docs = await db.audit_logs.find().sort("timestamp", -1).limit(500).to_list(length=500)
    return [doc_to_dict(doc) for doc in docs]


@router.post("/api/tmc/software-error-reports")
async def create_software_error_report(payload: SoftwareErrorReport, request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    now = datetime.utcnow()
    report = {
        "module": "Software Error",
        "action": "REPORT",
        "deviceId": payload.deviceId,
        "error": payload.error,
        "severity": payload.severity.lower(),
        "userId": str(getattr(request.state, "user_id", "")),
        "role": getattr(request.state, "role", None),
        "timestamp": now,
        "status": "OPEN",
    }
    await db.audit_logs.insert_one(report)
    await db.devices.update_one(
        {"$or": [{"id": payload.deviceId}, {"deviceId": payload.deviceId}, {"_id": payload.deviceId}]},
        {"$set": {"status": "fault", "lastError": payload.error, "updatedAt": now}},
    )
    return {"status": "REPORTED", "deviceId": payload.deviceId}


@router.get("/api/tmc/corridors")
async def tmc_corridors(request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    docs = await db.trips.find({"status": "ACTIVE"}).sort("startedAt", -1).limit(500).to_list(length=500)
    return [doc_to_dict(doc) for doc in docs]


@router.get("/api/admin/hospitals")
async def admin_hospitals(request: Request):
    _require(request, {"admin"})
    docs = await db.hospitals.find().sort("createdAt", -1).limit(500).to_list(length=500)
    return [doc_to_dict(doc) for doc in docs]


@router.get("/api/admin/ambulances")
async def admin_ambulances(request: Request):
    _require(request, {"admin"})
    drivers = await db.drivers.find({"status": {"$in": ["ACTIVE", "APPROVED", "Active"]}}).sort("createdAt", -1).limit(500).to_list(length=500)
    result = []
    seen_vehicles = set()
    for driver in drivers:
        hospital_id = driver.get("hospitalId")
        hospital = await db.hospitals.find_one({"id": hospital_id}) if hospital_id else None
        if hospital is None and hospital_id:
            hospital = await db.hospitals.find_one({"_id": hospital_id})
        amb_num = driver.get("ambulanceNumber")
        amb_doc = await db.ambulances.find_one({"vehicleNumber": amb_num}) if amb_num else None
        if amb_num:
            seen_vehicles.add(str(amb_num).upper())
        result.append({
            "id": str(driver.get("id") or driver.get("_id")),
            "ambulanceNumber": amb_num,
            "vehicleNumber": amb_num,
            "vehicleType": (amb_doc or {}).get("vehicleType") or driver.get("vehicleType") or "Ambulance",
            "status": (amb_doc or {}).get("status") or "Available",
            "driverAccountStatus": driver.get("status"),
            "assignedDriverId": str(driver.get("id") or driver.get("_id")),
            "driverName": driver.get("name"),
            "driverEmail": driver.get("email"),
            "hospitalId": hospital_id,
            "hospitalName": hospital.get("name") if hospital else None,
        })

    # Include standalone registered ambulances in db.ambulances not matched above
    extra_ambulances = await db.ambulances.find().sort("createdAt", -1).limit(200).to_list(length=200)
    for amb in extra_ambulances:
        vnum = amb.get("vehicleNumber")
        if vnum and str(vnum).upper() in seen_vehicles:
            continue
        hospital_id = amb.get("hospitalId")
        hospital = await db.hospitals.find_one({"id": hospital_id}) if hospital_id else None
        result.append({
            "id": str(amb.get("id") or amb.get("_id")),
            "ambulanceNumber": vnum,
            "vehicleNumber": vnum,
            "vehicleType": amb.get("vehicleType") or "Ambulance",
            "status": amb.get("status") or "Available",
            "assignedDriverId": amb.get("assignedDriverId"),
            "hospitalId": hospital_id,
            "hospitalName": hospital.get("name") if hospital else None,
        })
    return result


@router.get("/api/admin/overview")
async def admin_overview(request: Request):
    """Fast single-roundtrip aggregated overview for Admin System Overview dashboard."""
    _require(request, {"admin"})

    import re
    active_driver_filter = {"status": {"$in": ["ACTIVE", "APPROVED", "Active"]}}

    (
        hospitals_count,
        mo_docs,
        user_mo_docs,
        active_drivers_docs,
        ambulances_docs,
        drivers_count,
        tmc_users_count,
        devices_count,
        active_trips_docs,
        emergency_trips_count,
        recent_audit_docs,
        recent_trip_docs,
    ) = await asyncio.gather(
        db.hospitals.count_documents({}),
        db.medical_officers.find({}, {"_id": 1, "email": 1}).to_list(length=500),
        db.users.find({"role": "medical-officer"}, {"_id": 1, "email": 1}).to_list(length=500),
        db.drivers.find(active_driver_filter, {"_id": 1, "ambulanceNumber": 1}).to_list(length=500),
        db.ambulances.find({}, {"_id": 1, "vehicleNumber": 1, "status": 1}).to_list(length=500),
        db.drivers.count_documents(active_driver_filter),
        db.tmc_users.count_documents({}),
        db.devices.count_documents({}),
        db.trips.find(
            {"status": "ACTIVE"},
            {"_id": 1, "hospitalName": 1, "status": 1, "emergencyActive": 1, "startedAt": 1},
        ).sort("startedAt", -1).limit(5).to_list(length=5),
        db.trips.count_documents({"$or": [{"status": "ACTIVE"}, {"emergencyActive": True}]}),
        db.audit_logs.find(
            {},
            {"_id": 1, "action": 1, "module": 1, "hospitalName": 1, "timestamp": 1},
        ).sort("timestamp", -1).limit(8).to_list(length=8),
        db.trips.find(
            {},
            {"_id": 1, "hospitalName": 1, "status": 1, "startedAt": 1},
        ).sort("startedAt", -1).limit(8).to_list(length=8),
    )

    # Deduplicate medical officers count matching /api/admin/medical-officers
    seen_mo = set()
    for doc in mo_docs + user_mo_docs:
        doc_id = str(doc.get("_id"))
        email = str(doc.get("email") or "").lower()
        if doc_id in seen_mo or (email and email in seen_mo):
            continue
        seen_mo.add(doc_id)
        if email:
            seen_mo.add(email)

    # Deduplicate ambulances & compute active vs inactive status matching /api/admin/ambulances
    amb_status_by_vehicle = {}
    for amb in ambulances_docs:
        vnum = amb.get("vehicleNumber")
        if vnum:
            amb_status_by_vehicle[str(vnum).upper()] = amb.get("status") or "Available"

    seen_vehicles = set()
    active_amb_count = 0
    total_amb_count = 0
    active_re = re.compile(r"active|available|on trip", re.IGNORECASE)

    for drv in active_drivers_docs:
        vnum = drv.get("ambulanceNumber")
        if vnum:
            seen_vehicles.add(str(vnum).upper())
        st = amb_status_by_vehicle.get(str(vnum).upper(), "Available") if vnum else "Available"
        total_amb_count += 1
        if active_re.search(str(st)):
            active_amb_count += 1

    for amb in ambulances_docs:
        vnum = amb.get("vehicleNumber")
        if vnum and str(vnum).upper() in seen_vehicles:
            continue
        st = amb.get("status") or "Available"
        total_amb_count += 1
        if active_re.search(str(st)):
            active_amb_count += 1

    live_items = [doc_to_dict(d) for d in active_trips_docs]

    activity_items = []
    for doc in recent_audit_docs:
        item = doc_to_dict(doc)
        activity_items.append({
            "id": item.get("id"),
            "action": item.get("action"),
            "module": item.get("module"),
            "hospitalName": item.get("hospitalName"),
            "timestamp": item.get("timestamp"),
        })
    for doc in recent_trip_docs:
        item = doc_to_dict(doc)
        activity_items.append({
            "id": item.get("id"),
            "action": item.get("status"),
            "hospitalName": item.get("hospitalName"),
            "timestamp": item.get("startedAt"),
        })
    activity_items.sort(key=lambda x: str(x.get("timestamp") or ""), reverse=True)

    return {
        "counts": {
            "hospitals": hospitals_count,
            "medicalOfficers": len(seen_mo),
            "ambulances": total_amb_count,
            "drivers": drivers_count,
            "tmcUsers": tmc_users_count,
            "liveMonitoring": len(live_items),
            "emergencyTrips": emergency_trips_count,
            "devices": devices_count,
        },
        "ambulanceStatus": {
            "active": active_amb_count,
            "inactive": max(0, total_amb_count - active_amb_count),
        },
        "liveMonitoring": live_items,
        "activeTrips": live_items,
        "recentActivity": activity_items[:8],
    }


@router.get("/api/admin/audit-logs")
async def admin_audit_logs(request: Request):
    _require(request, {"admin"})
    docs = await db.audit_logs.find().sort("timestamp", -1).limit(1000).to_list(length=1000)
    return [doc_to_dict(doc) for doc in docs]


@router.get("/api/admin/software-error-reports")
async def admin_software_error_reports(request: Request):
    _require(request, {"admin"})
    docs = await db.audit_logs.find({"module": "Software Error"}).sort("timestamp", -1).limit(500).to_list(length=500)
    return [doc_to_dict(doc) for doc in docs]


def _parse_dt(val):
    if isinstance(val, datetime):
        return val.replace(tzinfo=None) if val.tzinfo else val
    if isinstance(val, str):
        try:
            return datetime.fromisoformat(val.replace("Z", "+00:00")).replace(tzinfo=None)
        except Exception:
            return None
    return None


@router.get("/api/reports/analytics")
async def get_system_analytics(request: Request):
    """
    Comprehensive verified analytics for Admin & TMC Reports:
    - Total/Completed/Active/Cancelled/Emergency trips
    - Average ambulance travel duration
    - Verified estimated time saved (strictly calculated only when BOTH baseline route.etaMin and actual duration exist)
    - Junction-wise activation & restoration counts
    - Ambulance usage breakdown
    - Communication & hardware failure counts
    """
    _require(request, {"admin", "tmc-operator", "tmc-supervisor", "tmc"})

    trips = await db.trips.find().sort("startedAt", -1).limit(1000).to_list(length=1000)
    junctions = await db.junctions.find().to_list(length=300)
    signal_events = await db.signal_events.find().sort("timestamp", -1).limit(1000).to_list(length=1000)
    incidents = await db.incidents.find().sort("timestamp", -1).limit(500).to_list(length=500)

    total_trips = len(trips)
    completed = [t for t in trips if str(t.get("status", "")).upper() == "COMPLETED"]
    active = [t for t in trips if str(t.get("status", "")).upper() == "ACTIVE"]
    cancelled = [t for t in trips if str(t.get("status", "")).upper() == "CANCELLED"]
    emergency_trips = [t for t in trips if t.get("emergencyActive") or str(t.get("emergencyReason", "")).strip()]

    durations_min = []
    time_saved_samples = []
    amb_map = {}

    for t in trips:
        amb_num = str(t.get("ambulanceNumber") or "UNASSIGNED").strip()
        if amb_num not in amb_map:
            amb_map[amb_num] = {
                "ambulanceNumber": amb_num,
                "totalTrips": 0,
                "completedTrips": 0,
                "emergencyTrips": 0,
                "totalDistanceKm": 0.0,
            }
        amb_map[amb_num]["totalTrips"] += 1
        if t.get("emergencyActive") or t.get("emergencyReason"):
            amb_map[amb_num]["emergencyTrips"] += 1

        dist_km = t.get("totalDistanceKm") or t.get("distanceTravelledKm") or (t.get("route") or {}).get("distanceKm") or 0
        try:
            amb_map[amb_num]["totalDistanceKm"] += float(dist_km or 0)
        except (TypeError, ValueError):
            pass

        if str(t.get("status", "")).upper() == "COMPLETED":
            amb_map[amb_num]["completedTrips"] += 1
            s_dt = _parse_dt(t.get("startedAt"))
            e_dt = _parse_dt(t.get("completedAt"))
            actual_min = None
            if s_dt and e_dt and e_dt >= s_dt:
                actual_min = (e_dt - s_dt).total_seconds() / 60.0
            elif isinstance(t.get("totalDurationMin"), (int, float)) and t["totalDurationMin"] > 0:
                actual_min = float(t["totalDurationMin"])

            if actual_min is not None and 0.2 <= actual_min <= 600:
                durations_min.append(actual_min)
                baseline_eta = (t.get("route") or {}).get("etaMin")
                if isinstance(baseline_eta, (int, float)) and baseline_eta > 0:
                    saved = max(0.0, float(baseline_eta) - actual_min)
                    time_saved_samples.append(saved)

    for entry in amb_map.values():
        entry["totalDistanceKm"] = round(entry["totalDistanceKm"], 2)

    # Junction-wise activation & restoration stats
    junc_stats_map = {}
    for j in junctions:
        jid = str(j.get("junction_id") or j.get("_id"))
        junc_stats_map[jid] = {
            "junction_id": jid,
            "name": j.get("name") or jid,
            "status": j.get("status") or "OFFLINE",
            "activations": 0,
            "restorations": 0,
            "incidents": 0,
        }

    for ev in signal_events:
        jid = str(ev.get("junctionId") or "")
        if not jid:
            continue
        if jid not in junc_stats_map:
            junc_stats_map[jid] = {"junction_id": jid, "name": jid, "status": "UNKNOWN", "activations": 0, "restorations": 0, "incidents": 0}
        st = str(ev.get("state") or ev.get("command") or "").upper()
        if st in {"EMERGENCY_ACTIVE", "AMBULANCE_CROSSING", "PREEMPT_EMERGENCY"}:
            junc_stats_map[jid]["activations"] += 1
        elif st in {"NORMAL", "RESTORING", "RESTORE_NORMAL"}:
            junc_stats_map[jid]["restorations"] += 1

    comm_failure_counts: dict[str, int] = {}
    for inc in incidents:
        itype = str(inc.get("type") or "OTHER")
        comm_failure_counts[itype] = comm_failure_counts.get(itype, 0) + 1
        jid = inc.get("junction_id")
        if jid and str(jid) in junc_stats_map:
            junc_stats_map[str(jid)]["incidents"] += 1

    return {
        "summary": {
            "totalTrips": total_trips,
            "completedTrips": len(completed),
            "activeTrips": len(active),
            "cancelledTrips": len(cancelled),
            "emergencyTrips": len(emergency_trips),
            "avgTravelTimeMin": round(sum(durations_min) / len(durations_min), 1) if durations_min else None,
            "totalEstimatedTimeSavedMin": round(sum(time_saved_samples), 1) if time_saved_samples else None,
            "avgTimeSavedPerTripMin": round(sum(time_saved_samples) / len(time_saved_samples), 1) if time_saved_samples else None,
            "verifiedTimeSavedSampleCount": len(time_saved_samples),
        },
        "junctionStats": list(junc_stats_map.values()),
        "ambulanceUsage": sorted(amb_map.values(), key=lambda x: x["totalTrips"], reverse=True),
        "communicationFailures": {
            "total": len(incidents),
            "byType": comm_failure_counts,
            "recent": [
                {
                    "incidentId": i.get("incident_id"),
                    "type": i.get("type"),
                    "severity": i.get("severity"),
                    "source": i.get("source"),
                    "status": i.get("status"),
                    "timestamp": i.get("timestamp"),
                    "description": i.get("description"),
                }
                for i in incidents[:20]
            ],
        },
    }
