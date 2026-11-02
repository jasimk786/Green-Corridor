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
    drivers = await db.users.find({"role": "driver"}).sort("createdAt", -1).limit(500).to_list(length=500)
    drivers = await db.drivers.find({"status": {"$in": ["ACTIVE", "APPROVED"]}}).sort("createdAt", -1).limit(500).to_list(length=500)
    result = []
    for driver in drivers:
        hospital_id = driver.get("hospitalId")
        hospital = await db.hospitals.find_one({"id": hospital_id}) if hospital_id else None
        if hospital is None and hospital_id:
            hospital = await db.hospitals.find_one({"_id": hospital_id})
        result.append({
            "id": str(driver.get("id") or driver.get("_id")),
            "ambulanceNumber": driver.get("ambulanceNumber"),
            "vehicleNumber": driver.get("ambulanceNumber"),
            "vehicleType": driver.get("vehicleType") or "Ambulance",
            "status": driver.get("status"),
            "assignedDriverId": str(driver.get("id") or driver.get("_id")),
            "driverName": driver.get("name"),
            "driverEmail": driver.get("email"),
            "hospitalId": hospital_id,
            "hospitalName": hospital.get("name") if hospital else None,
        })
    return result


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
