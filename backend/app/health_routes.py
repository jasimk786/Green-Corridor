# -*- coding: utf-8 -*-
"""System Health, Failure Detection & Incident Reporting API Routes.

Provides endpoints for:
- Admin & TMC System Health Dashboards
- Incident Lifecycle Management (Acknowledge, Resolve, Filter)
- Hardware Heartbeat Telemetry
- Trip Event Timelines
"""

from datetime import datetime
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

from app.database.mongodb import db
from app.operations_routes import _require
from app.services.system_health_service import (
    SystemHealthService,
    IncidentSeverity,
    IncidentStatus,
)

router = APIRouter(prefix="/api/health", tags=["System Health & Incidents"])


class HeartbeatIn(BaseModel):
    ambulance_id: str
    gps_status: str = "OK"  # OK, WEAK, STALE, FAULT
    emergency_button_status: str = "OK"  # OK, FAULT
    lora_status: str = "OK"  # OK, FAULT
    wifi_status: str = "OK"  # OK, FAULT
    sequence: int = 0
    battery_level: Optional[float] = None
    trip_id: Optional[str] = None


class ResolveIncidentIn(BaseModel):
    resolved_by: str = Field(..., min_length=2, description="Operator or engineer ID/name")
    resolution_notes: str = Field(..., min_length=5, description="Action taken to verify and resolve the failure")
    is_false_positive: bool = False


class EmergencyActivationReportIn(BaseModel):
    ambulance_id: str
    trip_id: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    reported_by: str = "Driver Emergency Toggle"


@router.get("/system-summary")
async def get_system_summary():
    """Provides high-level health metrics, counts, and active incidents for Admin & TMC."""
    summary = await SystemHealthService.get_system_health_summary()
    return {"status": "success", "data": summary}


@router.get("/incidents")
async def list_incidents(
    status_filter: Optional[str] = Query(None, alias="status"),
    severity: Optional[str] = Query(None),
    ambulance_id: Optional[str] = Query(None),
    junction_id: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
):
    """Retrieves system incidents with optional filters."""
    query: Dict[str, Any] = {}
    if status_filter:
        if status_filter.upper() == "ACTIVE":
            query["status"] = {"$in": [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING]}
        else:
            query["status"] = status_filter.upper()
    if severity:
        query["severity"] = severity.upper()
    if ambulance_id:
        query["ambulance_id"] = ambulance_id
    if junction_id:
        query["junction_id"] = junction_id

    incidents = await db.incidents.find(query).sort("timestamp", -1).to_list(limit)

    # Convert ObjectId to string
    for inc in incidents:
        inc["_id"] = str(inc["_id"])

    return {"status": "success", "count": len(incidents), "incidents": incidents}


@router.post("/incidents/{incident_id}/acknowledge")
async def acknowledge_incident(incident_id: str, request: Request, acknowledged_by: str = "TMC Operator"):
    """Acknowledges an open incident."""
    _require(request, {"admin", "tmc-operator", "tmc-supervisor", "tmc"})
    inc = await db.incidents.find_one({"incident_id": incident_id})
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")

    now_iso = datetime.utcnow().isoformat()
    await db.incidents.update_one(
        {"incident_id": incident_id},
        {"$set": {"status": IncidentStatus.ACKNOWLEDGED, "last_updated": now_iso}}
    )
    return {"status": "success", "incident_id": incident_id, "new_status": IncidentStatus.ACKNOWLEDGED}


@router.post("/incidents/{incident_id}/resolve")
async def resolve_incident(incident_id: str, payload: ResolveIncidentIn, request: Request):
    """Resolves an incident with mandatory resolution notes."""
    _require(request, {"admin", "tmc-operator", "tmc-supervisor", "tmc"})
    result = await SystemHealthService.resolve_incident(
        incident_id=incident_id,
        resolved_by=payload.resolved_by,
        resolution_notes=payload.resolution_notes,
        is_false_positive=payload.is_false_positive
    )
    if not result:
        raise HTTPException(status_code=404, detail="Incident not found")

    result["_id"] = str(result.get("_id", ""))
    return {"status": "success", "incident": result}


@router.post("/ambulance/heartbeat")
async def receive_heartbeat(payload: HeartbeatIn):
    """Receives periodic diagnostic heartbeat from the ambulance ESP32."""
    await SystemHealthService.process_ambulance_heartbeat(
        ambulance_id=payload.ambulance_id,
        gps_status=payload.gps_status,
        emergency_button_status=payload.emergency_button_status,
        lora_status=payload.lora_status,
        wifi_status=payload.wifi_status,
        sequence=payload.sequence,
        battery_level=payload.battery_level,
        trip_id=payload.trip_id
    )
    return {"status": "acknowledged", "server_time": datetime.utcnow().isoformat()}


@router.post("/ambulance/report-activation-failure")
async def report_activation_failure(payload: EmergencyActivationReportIn):
    """Triggered when driver presses emergency button but no activation confirmation arrives."""
    loc = None
    if payload.latitude and payload.longitude:
        loc = {"latitude": payload.latitude, "longitude": payload.longitude}

    await SystemHealthService.handle_emergency_activation_failure(
        ambulance_id=payload.ambulance_id,
        trip_id=payload.trip_id,
        last_known_location=loc,
        reported_by=payload.reported_by
    )
    return {"status": "incident_logged"}


@router.get("/trips/{trip_id}/timeline")
async def get_trip_timeline(trip_id: str):
    """Retrieves full chronological audit trail of all priority and incident events for a trip."""
    timeline = await db.trip_timelines.find({"trip_id": trip_id}).sort("timestamp", 1).to_list(200)
    for t in timeline:
        t["_id"] = str(t["_id"])
    return {"status": "success", "trip_id": trip_id, "events": timeline}

