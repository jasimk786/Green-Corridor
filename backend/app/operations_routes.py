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


def _require(request: Request, roles: set[str]) -> None:
    if not getattr(request.state, "user_id", None):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    if getattr(request.state, "role", None) not in roles:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")


@router.get("/api/tmc/signals")
async def tmc_signals(request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    docs = await db.devices.find({"type": {"$regex": "signal", "$options": "i"}}).sort("updatedAt", -1).to_list(length=500)
    return [doc_to_dict(doc) for doc in docs]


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
    docs = await db.trips.find({"$or": [{"status": "ACTIVE"}, {"route": {"$exists": True}}]}).sort("startedAt", -1).limit(500).to_list(length=500)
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
