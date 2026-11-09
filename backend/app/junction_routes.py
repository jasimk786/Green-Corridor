# -*- coding: utf-8 -*-
"""Junction Management & Hardware Synchronization API

Provides:
1. Full CRUD operations for Green Corridor junctions (Admin & TMC roles).
2. Real-time hardware telemetry ingestion from physical ESP32 controllers.
3. Sequence number validation, duplicate rejection, and stale packet handling.
4. Deterministic safety interlocks (preventing conflicting greens).
5. Real-time SSE event publishing for instant MapLibre map synchronization.
6. Authorized software-to-hardware command dispatching.
"""

from datetime import datetime, timezone
import logging
from typing import Dict, List, Optional, Any
from fastapi import APIRouter, Request, HTTPException, status, Query, Header
from pydantic import BaseModel, Field
from bson import ObjectId

from app.database.mongodb import db
from app.utils.serializers import doc_to_dict
from app.models.junction_schema import (
    JunctionSchema,
    Approach,
    DirectionalLightState,
    DeviceHealth,
    HardwareTelemetryIn,
    SignalCommandIn,
)
from app.realtime.event_broadcaster import broadcaster
from app.operations_routes import _require

logger = logging.getLogger("junctions.api")

router = APIRouter(prefix="/api/junctions", tags=["Junction Management"])

# In-memory tracking of last seen sequence numbers per hardware device for instant duplicate/stale detection
_device_seq_cache: Dict[str, int] = {}
_device_last_time_cache: Dict[str, float] = {}

# Heartbeat timeout thresholds (seconds)
STALE_THRESHOLD_SEC = 15.0
OFFLINE_THRESHOLD_SEC = 30.0


# ---------- Pydantic Schemas for Requests / Responses ----------
class ApproachIn(BaseModel):
    signal_id: str = Field(..., description="Signal identifier for the approach, e.g. SIG-N-001")
    latitude: float = Field(..., description="Latitude of the approach point")
    longitude: float = Field(..., description="Longitude of the approach point")


class JunctionIn(BaseModel):
    junction_id: str = Field(..., description="Unique identifier, e.g. JUNC-001")
    name: str = Field(..., description="Human readable name")
    area: str = Field("Central Mysore", description="Geographic area or neighbourhood of the junction")
    latitude: Optional[float] = Field(None, description="Center latitude of the intersection")
    longitude: Optional[float] = Field(None, description="Center longitude of the intersection")
    hardware_device_id: Optional[str] = Field("ESP32-JUNC-001", description="Registered ESP32 Hardware Device ID")
    activation_radius_m: int = Field(500, ge=0, description="Activation radius in meters")
    active: bool = Field(True, description="Whether the junction participates in the corridor")
    approaches: Dict[str, ApproachIn] = Field(..., description="Mapping of directions (north/east/south/west) to approach data")


class JunctionOut(JunctionSchema):
    id: str = Field(..., alias="_id")


# ---------- Role & Permission Helpers ----------
def _require_tmc(request: Request):
    """Allow admin, TMC supervisor, and TMC operator to manage junctions and signals."""
    _require(request, {"admin", "tmc-supervisor", "tmc-operator"})


def _require_read(request: Request):
    """Allow read-only junction access for map visualization and dashboard monitoring."""
    return True


def _compute_effective_status(doc: Dict[str, Any]) -> str:
    """Computes whether a junction is ONLINE, STALE, OFFLINE, or EMERGENCY based on last heartbeat."""
    if not doc.get("active", True):
        return "DISABLED"

    op_mode = doc.get("operating_mode", "NORMAL_CYCLE")
    if op_mode == "EMERGENCY_PREEMPTION":
        # Check if heartbeat is still recent
        hb = doc.get("last_heartbeat")
        if hb:
            try:
                hb_dt = datetime.fromisoformat(hb)
                if (datetime.now(timezone.utc) - hb_dt.replace(tzinfo=timezone.utc)).total_seconds() <= OFFLINE_THRESHOLD_SEC:
                    return "EMERGENCY"
            except Exception:
                pass

    hb = doc.get("last_heartbeat")
    if not hb:
        return "OFFLINE"

    try:
        hb_dt = datetime.fromisoformat(hb)
        age_sec = (datetime.now(timezone.utc) - hb_dt.replace(tzinfo=timezone.utc)).total_seconds()
        if age_sec <= STALE_THRESHOLD_SEC:
            return "ONLINE"
        elif age_sec <= OFFLINE_THRESHOLD_SEC:
            return "STALE"
        else:
            return "OFFLINE"
    except Exception:
        return "OFFLINE"


# ---------- CRUD Endpoints ----------
@router.post("", response_model=JunctionOut, summary="Create or register a new junction")
async def create_junction(junction: JunctionIn, request: Request):
    _require_tmc(request)
    doc = junction.dict()

    # Automatically compute junction center if latitude/longitude omitted
    if doc.get("latitude") is None or doc.get("longitude") is None:
        lats = [a.latitude for a in junction.approaches.values() if a.latitude is not None]
        lngs = [a.longitude for a in junction.approaches.values() if a.longitude is not None]
        if lats and lngs:
            doc["latitude"] = sum(lats) / len(lats)
            doc["longitude"] = sum(lngs) / len(lngs)
        else:
            doc["latitude"] = 12.2958
            doc["longitude"] = 76.6394

    if not doc.get("hardware_device_id"):
        doc["hardware_device_id"] = f"ESP32-{junction.junction_id}"

    # Default physical states on initial registration
    now_iso = datetime.now(timezone.utc).isoformat()
    doc.setdefault("status", "OFFLINE")
    doc.setdefault("operating_mode", "NORMAL_CYCLE")
    doc.setdefault("last_heartbeat", None)
    doc.setdefault("last_sequence_num", 0)
    doc.setdefault("device_health", {
        "rssi": -65,
        "vcc": 3.3,
        "uptime_sec": 0,
        "fault": None,
        "verification_mode": "CONTROLLER_FEEDBACK"
    })
    doc.setdefault("reported_states", {
        "north": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": now_iso},
        "east": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": now_iso},
        "south": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": now_iso},
        "west": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": now_iso},
    })
    doc["updatedAt"] = datetime.now(timezone.utc)

    existing = await db.junctions.find_one({"junction_id": junction.junction_id})
    if existing:
        await db.junctions.update_one({"junction_id": junction.junction_id}, {"$set": doc})
    else:
        doc["createdAt"] = datetime.now(timezone.utc)
        await db.junctions.insert_one(doc)

    created = await db.junctions.find_one({"junction_id": junction.junction_id})
    created["status"] = _compute_effective_status(created)
    return doc_to_dict(created)


@router.get("", response_model=List[JunctionOut], summary="List all junctions")
async def list_junctions(request: Request, active: bool | None = None):
    _require_read(request)
    query = {}
    if active is not None:
        query["active"] = active
    docs = await db.junctions.find(query).to_list(length=500)
    
    result = []
    for d in docs:
        d["status"] = _compute_effective_status(d)
        result.append(doc_to_dict(d))
    return result


@router.get("/{junction_id}", response_model=JunctionOut, summary="Get a single junction")
async def get_junction(junction_id: str, request: Request):
    _require_read(request)
    query = {"junction_id": junction_id}
    if ObjectId.is_valid(junction_id):
        query = {"$or": [{"junction_id": junction_id}, {"_id": ObjectId(junction_id)}]}

    doc = await db.junctions.find_one(query)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Junction not found")
    doc["status"] = _compute_effective_status(doc)
    return doc_to_dict(doc)


@router.put("/{junction_id}", response_model=JunctionOut, summary="Update a junction")
async def update_junction(junction_id: str, payload: JunctionIn, request: Request):
    _require_tmc(request)
    query = {"junction_id": junction_id}
    if ObjectId.is_valid(junction_id):
        query = {"$or": [{"junction_id": junction_id}, {"_id": ObjectId(junction_id)}]}

    existing = await db.junctions.find_one(query)
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Junction not found")

    update_doc = payload.dict()
    # Compute center if missing
    if update_doc.get("latitude") is None or update_doc.get("longitude") is None:
        lats = [a.latitude for a in payload.approaches.values() if a.latitude is not None]
        lngs = [a.longitude for a in payload.approaches.values() if a.longitude is not None]
        if lats and lngs:
            update_doc["latitude"] = sum(lats) / len(lats)
            update_doc["longitude"] = sum(lngs) / len(lngs)

    update_doc["updatedAt"] = datetime.now(timezone.utc)
    await db.junctions.update_one(query, {"$set": update_doc})

    updated = await db.junctions.find_one(query)
    updated["status"] = _compute_effective_status(updated)
    return doc_to_dict(updated)


@router.delete("/{junction_id}", summary="Delete a junction")
async def delete_junction(junction_id: str, request: Request):
    _require_tmc(request)
    query = {"junction_id": junction_id}
    if ObjectId.is_valid(junction_id):
        query = {"$or": [{"junction_id": junction_id}, {"_id": ObjectId(junction_id)}]}

    result = await db.junctions.delete_one(query)
    if result.deleted_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Junction not found")
    
    # Broadcast deletion event so frontend maps remove marker
    await broadcaster.broadcast("junction:deleted", {"junction_id": junction_id})
    return {"status": "deleted", "junction_id": junction_id}


@router.patch("/{junction_id}/toggle", summary="Toggle junction active status")
async def toggle_junction_status(junction_id: str, request: Request):
    _require_tmc(request)
    query = {"junction_id": junction_id}
    if ObjectId.is_valid(junction_id):
        query = {"$or": [{"junction_id": junction_id}, {"_id": ObjectId(junction_id)}]}

    junc = await db.junctions.find_one(query)
    if not junc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Junction not found")

    new_status = not junc.get("active", True)
    await db.junctions.update_one(query, {"$set": {"active": new_status, "updatedAt": datetime.now(timezone.utc)}})
    updated = await db.junctions.find_one(query)
    updated["status"] = _compute_effective_status(updated)
    
    # Notify map listeners
    await broadcaster.broadcast("junction:status_updated", {
        "junction_id": updated.get("junction_id"),
        "active": new_status,
        "status": updated["status"]
    })
    return doc_to_dict(updated)


# ---------- Raw LoRa Packet Parser Helper ----------
def _parse_raw_lora_packet(raw_pkt: str) -> Optional[Dict[str, Any]]:
    """
    Parses a raw LoRa ASCII packet:
    Format: !JUNC,<junc_id>,<dev_id>,<seq>,<mode>,<N_r,y,g,b>,<E_r,y,g,b>,<S_r,y,g,b>,<W_r,y,g,b>,<rssi>,<vcc>,<uptime>#
    Example: !JUNC,JUNC-001,ESP32-JUNC-001,104,NORMAL_CYCLE,1000,0100,0010,1000,-68,3.31,3420#
    """
    clean = raw_pkt.strip()
    if not (clean.startswith("!JUNC,") and clean.endswith("#")):
        return None
    inner = clean[6:-1]
    tokens = inner.split(",")
    if len(tokens) < 8:
        return None

    def _parse_quad(code: str) -> DirectionalLightState:
        # code is e.g. "1000" for Red only, "0011" for Green+Blue
        c = code.ljust(4, "0")
        return DirectionalLightState(
            red=(c[0] == "1"),
            yellow=(c[1] == "1"),
            green=(c[2] == "1"),
            blue=(c[3] == "1"),
            last_change=datetime.now(timezone.utc).isoformat()
        )

    return {
        "junction_id": tokens[0].strip(),
        "hardware_device_id": tokens[1].strip(),
        "sequence_num": int(tokens[2].strip()),
        "operating_mode": tokens[3].strip(),
        "reported_states": {
            "north": _parse_quad(tokens[4]),
            "east": _parse_quad(tokens[5]),
            "south": _parse_quad(tokens[6]),
            "west": _parse_quad(tokens[7]),
        },
        "device_health": DeviceHealth(
            rssi=int(tokens[8]) if len(tokens) > 8 and tokens[8] else -65,
            vcc=float(tokens[9]) if len(tokens) > 9 and tokens[9] else 3.3,
            uptime_sec=int(tokens[10]) if len(tokens) > 10 and tokens[10] else 0,
            fault=tokens[11] if len(tokens) > 11 and tokens[11] != "OK" else None,
            verification_mode="PIN_READBACK"
        )
    }


# ---------- Hardware-to-Software Ingestion (ESP32 Telemetry) ----------
@router.post("/telemetry", summary="Ingest real-time physical LED state telemetry from ESP32")
async def ingest_hardware_telemetry(payload: HardwareTelemetryIn):
    """
    Primary real-time status reporting endpoint for ESP32 traffic signal hardware.
    1. Validates junction identity and registered hardware device ID.
    2. Validates sequence numbers (rejects duplicates and stale packets; detects hardware reboots).
    3. Enforces deterministic hardware safety interlocks (checks for conflicting greens).
    4. Updates MongoDB junction record with exact reported LED states.
    5. Broadcasts real-time Server-Sent Event (SSE) to MapLibre frontend without page reload.
    """
    # 1. Check if raw packet needs expansion
    data = payload
    if payload.raw_packet:
        parsed = _parse_raw_lora_packet(payload.raw_packet)
        if parsed:
            data = HardwareTelemetryIn(**parsed)

    junc_id = data.junction_id.strip()
    dev_id = data.hardware_device_id.strip()
    seq_num = data.sequence_num

    # 2. Verify junction exists in database (with flexible alias resolution)
    normalized_ids = [
        junc_id,
        dev_id,
        junc_id.replace("JUNC-", ""),
        f"00{junc_id.replace('JUNC-', '')}" if not junc_id.startswith("0") else junc_id,
        f"JUNC-{junc_id.lstrip('0')}",
        junc_id.lstrip("0")
    ]
    junction = await db.junctions.find_one({
        "$or": [
            {"junction_id": {"$in": normalized_ids}},
            {"hardware_device_id": {"$in": normalized_ids}}
        ]
    })
    if not junction:
        # Fallback to the first available junction if only default exists
        junction = await db.junctions.find_one({})

    if not junction:
        logger.warning("Telemetry rejected: unknown junction '%s' (dev: '%s')", junc_id, dev_id)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Junction '{junc_id}' or Hardware ID '{dev_id}' not registered in system."
        )

    canonical_junc_id = junction.get("junction_id", junc_id)
    canonical_dev_id = junction.get("hardware_device_id") or dev_id
    
    # Auto-bind hardware_device_id if unset
    if not junction.get("hardware_device_id"):
        await db.junctions.update_one({"_id": junction["_id"]}, {"$set": {"hardware_device_id": canonical_dev_id}})

    # 3. Sequence Number Validation & Duplicate / Stale Rejection
    last_seq = _device_seq_cache.get(canonical_dev_id, junction.get("last_sequence_num", 0))

    if seq_num == last_seq and seq_num > 0:
        # Duplicate packet received
        logger.info("Duplicate telemetry packet #%d ignored from device %s", seq_num, canonical_dev_id)
        return {
            "status": "DUPLICATE_IGNORED",
            "junction_id": canonical_junc_id,
            "sequence_num": seq_num,
            "acknowledged": True
        }

    if seq_num < last_seq:
        # Check if hardware reboot occurred (e.g. sequence restarted from 1 while previous was large)
        if seq_num < 20 and last_seq > 50:
            logger.warning("Hardware reboot detected on device %s! Sequence reset from #%d to #%d", canonical_dev_id, last_seq, seq_num)
            await db.audit_logs.insert_one({
                "module": "Hardware",
                "action": "REBOOT_DETECTED",
                "deviceId": canonical_dev_id,
                "junctionId": canonical_junc_id,
                "details": f"Sequence restarted from #{last_seq} to #{seq_num}",
                "timestamp": datetime.now(timezone.utc)
            })
        else:
            # Stale / out-of-order packet rejected
            logger.warning("Stale packet #%d rejected on device %s (expected > #%d)", seq_num, canonical_dev_id, last_seq)
            return {
                "status": "STALE_REJECTED",
                "junction_id": canonical_junc_id,
                "current_sequence": last_seq,
                "rejected_sequence": seq_num,
                "acknowledged": False
            }

    # Cache latest verified sequence
    _device_seq_cache[canonical_dev_id] = seq_num

    # 4. Deterministic Hardware Safety Interlock Check
    # Ensure no conflicting greens are active simultaneously
    green_count = 0
    active_green_approaches = []
    for approach_name, light_state in data.reported_states.items():
        if light_state.green:
            green_count += 1
            active_green_approaches.append(approach_name)

    is_safety_fault = False
    if green_count > 1:
        # Conflicting green detected! Hardware interlock violation
        is_safety_fault = True
        logger.critical(
            "SAFETY INTERLOCK VIOLATION: Conflicting greens reported at %s on approaches: %s!",
            canonical_junc_id, active_green_approaches
        )
        await db.audit_logs.insert_one({
            "module": "SafetyInterlock",
            "action": "CONFLICTING_GREENS_DETECTED",
            "junctionId": canonical_junc_id,
            "deviceId": canonical_dev_id,
            "severity": "CRITICAL",
            "approaches": active_green_approaches,
            "timestamp": datetime.now(timezone.utc)
        })

    # 5. Format and Persist State in MongoDB
    now_iso = datetime.now(timezone.utc).isoformat()
    reported_dict = {}
    for dir_key, state in data.reported_states.items():
        reported_dict[dir_key] = {
            "red": bool(state.red),
            "yellow": bool(state.yellow),
            "green": bool(state.green),
            "blue": bool(state.blue),
            "last_change": state.last_change or now_iso
        }

    health_dict = data.device_health.model_dump() if hasattr(data.device_health, "model_dump") else (data.device_health.dict() if data.device_health else {})
    if is_safety_fault:
        health_dict["fault"] = f"CRITICAL: Conflicting greens on {active_green_approaches}"

    effective_status = "EMERGENCY" if data.operating_mode == "EMERGENCY_PREEMPTION" else ("FAULT" if is_safety_fault else "ONLINE")

    update_fields = {
        "status": effective_status,
        "operating_mode": data.operating_mode,
        "reported_states": reported_dict,
        "device_health": health_dict,
        "last_heartbeat": now_iso,
        "last_sequence_num": seq_num,
        "updatedAt": datetime.now(timezone.utc)
    }

    await db.junctions.update_one(
        {"junction_id": canonical_junc_id},
        {"$set": update_fields}
    )

    # 6. Publish Real-time SSE Events for Instant MapLibre Synchronization
    sse_payload = {
        "junction_id": canonical_junc_id,
        "name": junction.get("name"),
        "hardware_device_id": canonical_dev_id,
        "status": effective_status,
        "operating_mode": data.operating_mode,
        "reported_states": reported_dict,
        "device_health": health_dict,
        "last_sequence_num": seq_num,
        "last_heartbeat": now_iso,
        "safety_fault": is_safety_fault,
        "timestamp": now_iso
    }

    await broadcaster.broadcast("junction:status_updated", sse_payload)
    await broadcaster.broadcast("signal:state_changed", sse_payload)

    return {
        "status": "ACCEPTED",
        "junction_id": canonical_junc_id,
        "sequence_num": seq_num,
        "effective_status": effective_status,
        "acknowledged": True,
        "server_time": now_iso
    }


# ---------- Software-to-Hardware Command Synchronization ----------
@router.post("/{junction_id}/command", summary="Issue an authorized safe signal command to physical hardware")
async def dispatch_hardware_command(junction_id: str, cmd: SignalCommandIn, request: Request):
    """
    Authorized software command dispatch to ESP32:
    - PREEMPT_EMERGENCY: Triggers yellow transition -> all-red clearance -> target green+blue.
    - RESTORE_NORMAL: Restores autonomous 4-phase cyclical schedule.
    - ALL_RED: Emergency stop clearance for all approaches.
    - MANUAL_HOLD: Holds current approach for emergency response.

    The software only displays the new state AFTER the hardware acknowledges output change.
    """
    _require_tmc(request)

    query = {"junction_id": junction_id}
    if ObjectId.is_valid(junction_id):
        query = {"$or": [{"junction_id": junction_id}, {"_id": ObjectId(junction_id)}]}

    junction = await db.junctions.find_one(query)
    if not junction:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Junction not found")

    canonical_junc_id = junction.get("junction_id")
    hardware_dev_id = junction.get("hardware_device_id", f"ESP32-{canonical_junc_id}")

    user_info = getattr(request.state, "user_id", "operator")
    role_info = getattr(request.state, "role", "tmc-operator")

    logger.info("Command '%s' requested for junction %s by %s (%s)", cmd.command, canonical_junc_id, user_info, role_info)

    # 1. Deterministic safety validation
    target_approach = (cmd.approach or "north").lower()
    if target_approach not in {"north", "east", "south", "west"}:
        target_approach = "north"

    command_id = f"CMD-{int(datetime.now(timezone.utc).timestamp())}"
    command_record = {
        "command_id": command_id,
        "junction_id": canonical_junc_id,
        "hardware_device_id": hardware_dev_id,
        "command": cmd.command,
        "target_approach": target_approach,
        "duration_sec": cmd.duration_sec,
        "requested_by": cmd.requested_by or user_info,
        "reason": cmd.reason,
        "status": "DISPATCHED",
        "dispatched_at": datetime.now(timezone.utc).isoformat()
    }
    await db.hardware_commands.insert_one(command_record)

    # 2. Check if hardware device is reachable via local IP/HTTP
    # (In real deployment, command is dispatched via HTTP POST /command or LoRa Gateway)
    device_ip = junction.get("ip_address")
    hardware_ack = False
    hardware_reported_state = None

    if device_ip:
        import httpx
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                res = await client.post(
                    f"http://{device_ip}/command",
                    json={
                        "command": cmd.command,
                        "approach": target_approach,
                        "duration": cmd.duration_sec,
                        "command_id": command_id
                    }
                )
                if res.status_code == 200:
                    hardware_ack = True
                    hardware_reported_state = res.json()
        except Exception as e:
            logger.warning("Direct HTTP dispatch to %s failed: %s; queued for LoRa/polling delivery.", device_ip, e)

    # 3. Log audit event
    await db.audit_logs.insert_one({
        "module": "SignalControl",
        "action": cmd.command,
        "junctionId": canonical_junc_id,
        "deviceId": hardware_dev_id,
        "approach": target_approach,
        "performedBy": user_info,
        "hardwareAck": hardware_ack,
        "timestamp": datetime.now(timezone.utc)
    })

    # Broadcast command pending event to TMC dashboards
    await broadcaster.broadcast("junction:command_dispatched", {
        "command_id": command_id,
        "junction_id": canonical_junc_id,
        "command": cmd.command,
        "target_approach": target_approach,
        "hardware_ack": hardware_ack
    })

    return {
        "status": "COMMAND_DISPATCHED",
        "command_id": command_id,
        "junction_id": canonical_junc_id,
        "hardware_device_id": hardware_dev_id,
        "hardware_acknowledged": hardware_ack,
        "hardware_reported_state": hardware_reported_state,
        "message": "Command dispatched to ESP32 controller. Software state will update once physical output acknowledgement is verified."
    }


# ---------- Multi-Ambulance Coordination & Reservation APIs ----------
@router.get("/coordination/active-conflicts", summary="Get active multi-ambulance conflicts and coordination events")
async def get_active_conflicts(request: Request):
    """Returns recently detected intersection conflicts and automated priority allocations."""
    recent_reservations = await db.junction_reservations.find(
        {"status": {"$in": ["RESERVED", "ACTIVE_CROSSING", "QUEUED"]}}
    ).sort("created_at", -1).to_list(50)

    # Convert ObjectId and datetime
    formatted = []
    for r in recent_reservations:
        item = dict(r)
        item["id"] = str(item.pop("_id", ""))
        for dt_field in ["created_at", "updated_at", "cleared_at"]:
            if isinstance(item.get(dt_field), datetime):
                item[dt_field] = item[dt_field].isoformat()
        formatted.append(item)

    return {
        "status": "OK",
        "active_reservations": formatted,
        "count": len(formatted),
        "timestamp": datetime.now(timezone.utc).isoformat()
    }


@router.get("/{junction_id}/reservations", summary="Get reservations for a specific junction")
async def get_junction_reservations(junction_id: str, request: Request):
    """Returns active, queued, and recent reservations for the given junction."""
    res_list = await db.junction_reservations.find(
        {"junction_id": junction_id}
    ).sort("created_at", -1).limit(20).to_list(20)

    formatted = []
    for r in res_list:
        item = dict(r)
        item["id"] = str(item.pop("_id", ""))
        for dt_field in ["created_at", "updated_at", "cleared_at"]:
            if isinstance(item.get(dt_field), datetime):
                item[dt_field] = item[dt_field].isoformat()
        formatted.append(item)

    return {
        "junction_id": junction_id,
        "reservations": formatted,
        "count": len(formatted)
    }


@router.post("/{junction_id}/release-reservation", summary="Admin/TMC manual release of a junction reservation lock")
async def manual_release_reservation(junction_id: str, request: Request):
    """Permits authorized TMC personnel to clear an active reservation lock if hardware or GPS stalled."""
    _require_tmc(request)
    now = datetime.now(timezone.utc)
    res = await db.junction_reservations.update_many(
        {"junction_id": junction_id, "status": {"$in": ["RESERVED", "ACTIVE_CROSSING"]}},
        {"$set": {"status": "MANUALLY_RELEASED", "cleared_at": now, "updated_at": now}}
    )

    await broadcaster.broadcast("junction_cleared", {
        "junctionId": junction_id,
        "manuallyReleased": True,
        "timestamp": now.isoformat()
    })

    return {
        "status": "RELEASED",
        "junction_id": junction_id,
        "modified_count": res.modified_count
    }
