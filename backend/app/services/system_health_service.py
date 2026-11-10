# -*- coding: utf-8 -*-
"""System Health, Failure Detection, Incident Reporting & Reliability Service.

Monitors end-to-end reliability across:
- Ambulance Subsystems: ESP32, GPS, Emergency Button, LoRa, Wi-Fi, WebSocket, Heartbeats
- Traffic Intersections: Traffic Master, Traffic Slave, 4-Way Approach Signals, Restoration
- Backend & Cloud: MongoDB, WebSocket, Event Broadcaster
"""

import asyncio
from datetime import datetime
import json
import logging
import math
import os
from typing import Any, Dict, List, Optional
import uuid

from app.database.mongodb import db
from app.realtime.event_broadcaster import broadcaster

logger = logging.getLogger(__name__)

# =====================================================================
# CONFIGURABLE TIMEOUTS (Seconds) - Overrideable via Environment
# =====================================================================
SIGNAL_RESPONSE_TIMEOUT = float(os.getenv("SIGNAL_RESPONSE_TIMEOUT", "8.0"))
SIGNAL_RESTORE_TIMEOUT = float(os.getenv("SIGNAL_RESTORE_TIMEOUT", "12.0"))
AMBULANCE_HEARTBEAT_TIMEOUT = float(os.getenv("AMBULANCE_HEARTBEAT_TIMEOUT", "15.0"))
GPS_STALE_TIMEOUT = float(os.getenv("GPS_STALE_TIMEOUT", "15.0"))
LORA_ACK_TIMEOUT = float(os.getenv("LORA_ACK_TIMEOUT", "6.0"))
WEBSOCKET_TIMEOUT = float(os.getenv("WEBSOCKET_TIMEOUT", "10.0"))
EMERGENCY_ACTIVATION_TIMEOUT = float(os.getenv("EMERGENCY_ACTIVATION_TIMEOUT", "5.0"))
STALE_TRIP_AUTO_CANCEL_SEC = float(os.getenv("STALE_TRIP_AUTO_CANCEL_SEC", "600.0"))

# =====================================================================
# ENUMS & CONSTANTS
# =====================================================================
class HealthState:
    HEALTHY = "HEALTHY"
    WARNING = "WARNING"
    DEGRADED = "DEGRADED"
    FAILED = "FAILED"
    OFFLINE = "OFFLINE"
    UNKNOWN = "UNKNOWN"

class IncidentSeverity:
    CRITICAL = "CRITICAL"
    HIGH = "HIGH"
    WARNING = "WARNING"
    INFO = "INFO"

class IncidentStatus:
    OPEN = "OPEN"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    INVESTIGATING = "INVESTIGATING"
    RESOLVED = "RESOLVED"
    FALSE_POSITIVE = "FALSE_POSITIVE"

class IncidentType:
    SIGNAL_COMMUNICATION_FAILURE = "SIGNAL_COMMUNICATION_FAILURE"
    SIGNAL_DATA_LOSS = "SIGNAL_DATA_LOSS"
    SIGNAL_RESTORATION_FAILURE = "SIGNAL_RESTORATION_FAILURE"
    SIGNAL_STATE_MISMATCH = "SIGNAL_STATE_MISMATCH"
    RESTORE_ACK_TIMEOUT = "RESTORE_ACK_TIMEOUT"
    EMERGENCY_ACTIVATION_FAILURE = "EMERGENCY_ACTIVATION_FAILURE"
    AMBULANCE_OFFLINE = "AMBULANCE_OFFLINE"
    GPS_STALE = "GPS_STALE"
    GPS_FAILED = "GPS_FAILED"
    LORA_COMMUNICATION_FAILURE = "LORA_COMMUNICATION_FAILURE"
    TRAFFIC_MASTER_OFFLINE = "TRAFFIC_MASTER_OFFLINE"
    TRAFFIC_SLAVE_OFFLINE = "TRAFFIC_SLAVE_OFFLINE"
    CLOUD_COMMUNICATION_FAILURE = "CLOUD_COMMUNICATION_FAILURE"

class GpsState:
    GPS_OK = "GPS_OK"
    GPS_WEAK = "GPS_WEAK"
    GPS_STALE = "GPS_STALE"
    GPS_FAILED = "GPS_FAILED"


class SystemHealthService:
    """Central engine for System Health, Real-time Failure Detection and Incident Management."""

    # In-memory tracking of ambulances, junctions, and sequence counters
    _ambulance_health: Dict[str, Dict[str, Any]] = {}
    _junction_health: Dict[str, Dict[str, Any]] = {}
    _signal_packet_history: Dict[str, Dict[str, Any]] = {}
    _pre_emergency_states: Dict[str, Dict[str, Any]] = {}
    _active_incidents: Dict[str, Dict[str, Any]] = {}

    @classmethod
    def get_ambulance_health(cls, ambulance_id: str) -> Dict[str, Any]:
        if ambulance_id not in cls._ambulance_health:
            cls._ambulance_health[ambulance_id] = {
                "ambulance_id": ambulance_id,
                "overall_health": HealthState.UNKNOWN,
                "esp32": HealthState.UNKNOWN,
                "gps": GpsState.GPS_OK,
                "emergency_button": HealthState.HEALTHY,
                "lora": HealthState.UNKNOWN,
                "wifi": HealthState.UNKNOWN,
                "websocket": HealthState.UNKNOWN,
                "battery_level": None,
                "last_heartbeat": None,
                "last_gps_update": None,
                "last_location": None,
                "current_trip_id": None,
                "destination": None,
                "emergency_active": False,
                "consecutive_packet_drops": 0,
                "last_sequence": 0,
            }
        return cls._ambulance_health[ambulance_id]

    @classmethod
    def get_junction_health(cls, junction_id: str) -> Dict[str, Any]:
        if junction_id not in cls._junction_health:
            cls._junction_health[junction_id] = {
                "junction_id": junction_id,
                "name": junction_id,
                "overall_health": HealthState.HEALTHY,
                "traffic_master": HealthState.HEALTHY,
                "traffic_slave": HealthState.HEALTHY,
                "signal_communication": HealthState.HEALTHY,
                "restoration_status": "NORMAL",
                "last_response": None,
                "last_communication": None,
                "active_ambulance_id": None,
                "active_trip_id": None,
                "dropped_messages_count": 0,
                "last_packet_sequence": None,
                "expected_state": "NORMAL",
                "current_state": "NORMAL",
            }
        return cls._junction_health[junction_id]

    # =================================================================
    # 1. INCIDENT MANAGEMENT & FAILURE CORRELATION
    # =================================================================
    @classmethod
    async def create_incident(
        cls,
        incident_type: str,
        severity: str,
        source: str,
        description: str,
        ambulance_id: Optional[str] = None,
        junction_id: Optional[str] = None,
        signal_id: Optional[str] = None,
        trip_id: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Creates or updates a system incident. Correlates related failures
        (e.g., Traffic Master Offline causes Signal Communication Timeouts)
        to prevent alert flooding.
        """
        now_dt = datetime.utcnow()
        now_iso = now_dt.isoformat()

        # Check for correlated existing open incident
        correlation_key = f"{source}:{incident_type}:{junction_id or ambulance_id or 'global'}"

        # If a controller is already offline, correlate downstream signal timeout
        if incident_type in {IncidentType.SIGNAL_COMMUNICATION_FAILURE, IncidentType.RESTORE_ACK_TIMEOUT}:
            j_health = cls.get_junction_health(junction_id or "")
            if j_health.get("traffic_master") == HealthState.OFFLINE:
                logger.info("Correlating %s to existing TRAFFIC_MASTER_OFFLINE on %s", incident_type, junction_id)
                # Append to existing incident rather than duplicating
                existing = await db.incidents.find_one({
                    "junction_id": junction_id,
                    "type": IncidentType.TRAFFIC_MASTER_OFFLINE,
                    "status": {"$in": [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING]}
                })
                if existing:
                    await db.incidents.update_one(
                        {"_id": existing["_id"]},
                        {
                            "$push": {
                                "related_events": {
                                    "type": incident_type,
                                    "timestamp": now_iso,
                                    "details": details or {},
                                }
                            },
                            "$set": {"last_updated": now_iso}
                        }
                    )
                    return existing

        # Check if identical open incident already active
        existing_active = await db.incidents.find_one({
            "type": incident_type,
            "source": source,
            "junction_id": junction_id,
            "ambulance_id": ambulance_id,
            "status": {"$in": [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING]}
        })

        if existing_active:
            # Update occurrence count and duration
            inc_id = existing_active["incident_id"]
            first_time = datetime.fromisoformat(existing_active["timestamp"])
            duration_sec = round((now_dt - first_time).total_seconds(), 1)
            await db.incidents.update_one(
                {"_id": existing_active["_id"]},
                {
                    "$set": {
                        "last_updated": now_iso,
                        "duration_seconds": duration_sec,
                        "details": details or existing_active.get("details", {}),
                    },
                    "$inc": {"occurrence_count": 1}
                }
            )
            return existing_active

        # Create new unique incident
        incident_id = f"INC-{now_dt.strftime('%y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
        doc = {
            "incident_id": incident_id,
            "type": incident_type,
            "severity": severity,
            "source": source,
            "ambulance_id": ambulance_id,
            "junction_id": junction_id,
            "signal_id": signal_id,
            "trip_id": trip_id,
            "timestamp": now_iso,
            "last_updated": now_iso,
            "status": IncidentStatus.OPEN,
            "description": description,
            "duration_seconds": 0.0,
            "occurrence_count": 1,
            "details": details or {},
            "related_events": [],
            "resolved_at": None,
            "resolved_by": None,
            "resolution_notes": None,
        }

        await db.incidents.insert_one(doc)

        # Log to emergency trip timeline if associated with a trip
        if trip_id:
            await cls.record_trip_timeline(
                trip_id=trip_id,
                event_name=f"INCIDENT: {incident_type}",
                severity=severity,
                description=description,
                metadata={"incident_id": incident_id, "junction_id": junction_id, "details": details}
            )

        # Broadcast via WebSocket: Role-based routing (Admin gets all, TMC gets operationally critical)
        alert_payload = {
            "incidentId": incident_id,
            "type": incident_type,
            "severity": severity,
            "source": source,
            "ambulanceId": ambulance_id,
            "junctionId": junction_id,
            "signalId": signal_id,
            "tripId": trip_id,
            "timestamp": now_iso,
            "status": IncidentStatus.OPEN,
            "description": description,
            "details": details or {},
        }

        # 1. Broadcaster to Admin
        await broadcaster.broadcast("system:incident_alert", alert_payload)

        # 2. Broadcaster to TMC if operationally significant
        if severity in {IncidentSeverity.CRITICAL, IncidentSeverity.HIGH} or incident_type in {
            IncidentType.SIGNAL_RESTORATION_FAILURE,
            IncidentType.SIGNAL_COMMUNICATION_FAILURE,
            IncidentType.AMBULANCE_OFFLINE,
            IncidentType.EMERGENCY_ACTIVATION_FAILURE,
            IncidentType.TRAFFIC_MASTER_OFFLINE,
        }:
            await broadcaster.broadcast("tmc:priority_incident", alert_payload)

        return doc

    @classmethod
    async def resolve_incident(
        cls,
        incident_id: str,
        resolved_by: str,
        resolution_notes: str,
        is_false_positive: bool = False
    ) -> Optional[Dict[str, Any]]:
        """Resolves an incident with mandatory resolution notes audit."""
        now_iso = datetime.utcnow().isoformat()
        status = IncidentStatus.FALSE_POSITIVE if is_false_positive else IncidentStatus.RESOLVED

        inc = await db.incidents.find_one({"incident_id": incident_id})
        if not inc:
            return None

        first_time = datetime.fromisoformat(inc["timestamp"])
        duration_sec = round((datetime.utcnow() - first_time).total_seconds(), 1)

        update = {
            "status": status,
            "resolved_at": now_iso,
            "resolved_by": resolved_by,
            "resolution_notes": resolution_notes,
            "duration_seconds": duration_sec,
            "last_updated": now_iso,
        }
        await db.incidents.update_one({"incident_id": incident_id}, {"$set": update})

        # Broadcast update
        await broadcaster.broadcast("system:incident_resolved", {
            "incidentId": incident_id,
            "status": status,
            "resolvedBy": resolved_by,
            "resolutionNotes": resolution_notes,
            "resolvedAt": now_iso,
            "durationSeconds": duration_sec,
        })

        if inc.get("trip_id"):
            await cls.record_trip_timeline(
                trip_id=inc["trip_id"],
                event_name="INCIDENT_RESOLVED",
                severity="INFO",
                description=f"Incident {incident_id} resolved by {resolved_by}: {resolution_notes}",
                metadata={"incident_id": incident_id, "duration_sec": duration_sec}
            )

        return {**inc, **update}

    # =================================================================
    # 2. TRAFFIC SIGNAL & CONTROLLER MONITORING
    # =================================================================
    @classmethod
    async def capture_previous_signal_state(cls, junction_id: str, current_lights: Dict[str, str]):
        """Stores the pre-emergency 4-way traffic cycle before preemption starts."""
        cls._pre_emergency_states[junction_id] = {
            "junction_id": junction_id,
            "captured_at": datetime.utcnow().isoformat(),
            "lights": dict(current_lights or {}),
        }
        await db.signal_states.insert_one({
            "junction_id": junction_id,
            "type": "PRE_EMERGENCY_STATE",
            "lights": current_lights,
            "timestamp": datetime.utcnow().isoformat()
        })
        logger.info("Captured pre-emergency signal state for junction %s: %s", junction_id, current_lights)

    @classmethod
    def get_previous_signal_state(cls, junction_id: str) -> Optional[Dict[str, Any]]:
        return cls._pre_emergency_states.get(junction_id)

    @classmethod
    async def record_signal_telemetry(
        cls,
        junction_id: str,
        controller_id: str,
        sequence: int,
        state: str,
        lights: Dict[str, str],
        ambulance_id: Optional[str] = None,
        trip_id: Optional[str] = None,
    ):
        """Processes live packet telemetry from Traffic Master / Slave and tracks data loss."""
        now_dt = datetime.utcnow()
        now_iso = now_dt.isoformat()
        j_health = cls.get_junction_health(junction_id)

        # Track Packet Drops / Gaps
        history = cls._signal_packet_history.setdefault(junction_id, {
            "last_seq": sequence,
            "dropped_count": 0,
            "first_drop_at": None,
            "last_drop_at": None,
        })

        expected_seq = (history["last_seq"] + 1) if history["last_seq"] is not None else sequence
        if sequence > expected_seq:
            gap = sequence - expected_seq
            history["dropped_count"] += gap
            if not history["first_drop_at"]:
                history["first_drop_at"] = now_iso
            history["last_drop_at"] = now_iso
            j_health["dropped_messages_count"] += gap

            # If gap exceeds 2 packets, report SIGNAL_DATA_LOSS
            if gap >= 2:
                drop_duration = round((now_dt - datetime.fromisoformat(history["first_drop_at"])).total_seconds(), 1)
                await cls.create_incident(
                    incident_type=IncidentType.SIGNAL_DATA_LOSS,
                    severity=IncidentSeverity.WARNING,
                    source=f"Junction:{junction_id}",
                    junction_id=junction_id,
                    ambulance_id=ambulance_id,
                    trip_id=trip_id,
                    description=f"Traffic Signal Data Loss at {junction_id}: {gap} dropped packets ({drop_duration}s duration)",
                    details={
                        "expectedSequence": expected_seq,
                        "receivedSequence": sequence,
                        "droppedPackets": gap,
                        "totalDrops": history["dropped_count"],
                        "durationSec": drop_duration,
                    }
                )

        history["last_seq"] = sequence

        # Update controller and signal state
        j_health["last_communication"] = now_iso
        j_health["last_response"] = now_iso
        j_health["current_state"] = state
        j_health["traffic_master"] = HealthState.HEALTHY
        j_health["signal_communication"] = HealthState.HEALTHY

    @classmethod
    async def verify_signal_restoration(
        cls,
        junction_id: str,
        ambulance_id: str,
        trip_id: str,
        actual_state: str,
        actual_lights: Dict[str, str],
        expected_state: str = "NORMAL"
    ) -> bool:
        """
        Critical Verification: Validates that a traffic signal returned to its previous
        or normal state after an ambulance cleared the junction.
        Generates CRITICAL incidents on failure or mismatch.
        """
        now_iso = datetime.utcnow().isoformat()
        j_health = cls.get_junction_health(junction_id)

        # Check if signal is stuck in EMERGENCY_ACTIVE or AMBULANCE_CROSSING
        is_stuck_emergency = actual_state in {"EMERGENCY_ACTIVE", "AMBULANCE_CROSSING"}

        if is_stuck_emergency:
            j_health["overall_health"] = HealthState.FAILED
            j_health["restoration_status"] = "FAILED"

            await cls.create_incident(
                incident_type=IncidentType.SIGNAL_RESTORATION_FAILURE,
                severity=IncidentSeverity.CRITICAL,
                source=f"Junction:{junction_id}",
                junction_id=junction_id,
                ambulance_id=ambulance_id,
                trip_id=trip_id,
                description=f"CRITICAL: Signal at {junction_id} failed to restore to NORMAL after ambulance {ambulance_id} cleared.",
                details={
                    "ambulanceStatus": "CLEARED_JUNCTION",
                    "expectedState": expected_state,
                    "actualState": actual_state,
                    "actualLights": actual_lights,
                    "failureDurationSec": 12.0,
                }
            )
            return False

        # Check if actual lights match expected restored state
        prev_state = cls.get_previous_signal_state(junction_id)
        if prev_state and prev_state.get("lights"):
            prev_lights = prev_state["lights"]
            # Check for major discrepancy (e.g. green lights stuck)
            green_mismatch = any(
                actual_lights.get(d) == "GREEN_BLUE" for d in ["north", "east", "south", "west"]
            )
            if green_mismatch:
                await cls.create_incident(
                    incident_type=IncidentType.SIGNAL_STATE_MISMATCH,
                    severity=IncidentSeverity.HIGH,
                    source=f"Junction:{junction_id}",
                    junction_id=junction_id,
                    ambulance_id=ambulance_id,
                    trip_id=trip_id,
                    description=f"Signal state mismatch at {junction_id}: Priority green lights still active after restore command.",
                    details={"expected": prev_lights, "actual": actual_lights}
                )
                return False

        # Restoration confirmed
        j_health["overall_health"] = HealthState.HEALTHY
        j_health["restoration_status"] = "RESTORED"
        logger.info("Signal restoration verified successfully for junction %s", junction_id)
        return True

    # =================================================================
    # 3. AMBULANCE SUBSYSTEMS & EMERGENCY BUTTON MONITORING
    # =================================================================
    @classmethod
    async def process_ambulance_heartbeat(
        cls,
        ambulance_id: str,
        gps_status: str,
        emergency_button_status: str,
        lora_status: str,
        wifi_status: str,
        sequence: int,
        battery_level: Optional[float] = None,
        trip_id: Optional[str] = None,
    ):
        """Processes high-frequency ambulance heartbeat packets."""
        now_dt = datetime.utcnow()
        now_iso = now_dt.isoformat()
        amb = cls.get_ambulance_health(ambulance_id)

        amb["last_heartbeat"] = now_iso
        amb["esp32"] = HealthState.HEALTHY
        amb["lora"] = HealthState.HEALTHY if lora_status == "OK" else HealthState.DEGRADED
        amb["wifi"] = HealthState.HEALTHY if wifi_status == "OK" else HealthState.WARNING
        amb["websocket"] = HealthState.HEALTHY
        amb["battery_level"] = battery_level

        # Evaluate GPS
        if gps_status == "OK":
            amb["gps"] = GpsState.GPS_OK
        elif gps_status == "WEAK":
            amb["gps"] = GpsState.GPS_WEAK
        elif gps_status == "STALE":
            amb["gps"] = GpsState.GPS_STALE
        else:
            amb["gps"] = GpsState.GPS_FAILED

        # Evaluate Button Hardware Diagnostic
        if emergency_button_status == "FAULT":
            amb["emergency_button"] = HealthState.FAILED
            await cls.create_incident(
                incident_type="BUTTON_HARDWARE_FAILURE",
                severity=IncidentSeverity.HIGH,
                source=f"Ambulance:{ambulance_id}",
                ambulance_id=ambulance_id,
                trip_id=trip_id,
                description=f"Ambulance {ambulance_id} hardware diagnostic reported physical button failure.",
                details={"diagnosticReport": emergency_button_status}
            )
        else:
            amb["emergency_button"] = HealthState.HEALTHY

        # Determine overall ambulance health
        if amb["gps"] in {GpsState.GPS_FAILED, GpsState.GPS_STALE} or amb["lora"] == HealthState.FAILED:
            amb["overall_health"] = HealthState.DEGRADED
        elif amb["emergency_button"] == HealthState.FAILED:
            amb["overall_health"] = HealthState.WARNING
        else:
            amb["overall_health"] = HealthState.HEALTHY

    @classmethod
    async def handle_emergency_activation_failure(
        cls,
        ambulance_id: str,
        trip_id: Optional[str] = None,
        last_known_location: Optional[Dict[str, float]] = None,
        reported_by: str = "Driver UI / Telemetry Timeout",
    ):
        """
        Invoked when emergency mode was triggered or expected, but the backend
        did not receive confirmation from the hardware controller within EMERGENCY_ACTIVATION_TIMEOUT.
        Classifies possible root causes: BUTTON, ESP32, LORA, WIFI, WEBSOCKET, POWER, UNKNOWN.
        """
        amb = cls.get_ambulance_health(ambulance_id)
        possible_causes = ["BUTTON", "POWER", "UNKNOWN"]
        if amb.get("wifi") != HealthState.HEALTHY:
            possible_causes.append("WIFI")
        if amb.get("websocket") != HealthState.HEALTHY:
            possible_causes.append("WEBSOCKET")
        if amb.get("lora") != HealthState.HEALTHY:
            possible_causes.append("LORA")
        if amb.get("esp32") != HealthState.HEALTHY:
            possible_causes.append("ESP32")

        await cls.create_incident(
            incident_type=IncidentType.EMERGENCY_ACTIVATION_FAILURE,
            severity=IncidentSeverity.CRITICAL,
            source=f"Ambulance:{ambulance_id}",
            ambulance_id=ambulance_id,
            trip_id=trip_id,
            description=f"CRITICAL: Emergency button activation event not received from {ambulance_id} within {EMERGENCY_ACTIVATION_TIMEOUT}s.",
            details={
                "reportedBy": reported_by,
                "possibleCauses": possible_causes,
                "lastKnownLocation": last_known_location or amb.get("last_location"),
                "ambulanceSubsystems": {
                    "esp32": amb.get("esp32"),
                    "gps": amb.get("gps"),
                    "lora": amb.get("lora"),
                    "wifi": amb.get("wifi"),
                    "websocket": amb.get("websocket"),
                }
            }
        )

    @classmethod
    async def update_ambulance_telemetry(
        cls,
        ambulance_id: str,
        latitude: float,
        longitude: float,
        speed_kmh: float,
        heading: int,
        is_emergency: bool,
        trip_id: Optional[str] = None,
        destination_info: Optional[Dict[str, Any]] = None,
    ):
        """Updates live ambulance position, tracking GPS staleness and destination info."""
        now_dt = datetime.utcnow()
        now_iso = now_dt.isoformat()
        amb = cls.get_ambulance_health(ambulance_id)

        amb["last_gps_update"] = now_iso
        amb["last_location"] = {"latitude": latitude, "longitude": longitude}
        amb["current_trip_id"] = trip_id
        amb["emergency_active"] = is_emergency
        amb["gps"] = GpsState.GPS_OK
        amb["esp32"] = HealthState.HEALTHY
        amb["websocket"] = HealthState.HEALTHY

        if destination_info:
            old_dest = amb.get("destination")
            amb["destination"] = destination_info
            if old_dest and old_dest.get("name") != destination_info.get("name") and trip_id:
                await cls.record_trip_timeline(
                    trip_id=trip_id,
                    event_name="DESTINATION_UPDATED",
                    severity="INFO",
                    description=f"Destination changed from '{old_dest.get('name')}' to '{destination_info.get('name')}'",
                    metadata={"old": old_dest, "new": destination_info}
                )

    # =================================================================
    # 4. BACKGROUND HEALTH WATCHDOG (Timeouts & Stale Checks)
    # =================================================================
    @classmethod
    async def run_health_watchdog(cls):
        """
        Background watchdog loop executed every 3 seconds to check for:
        - Stale GPS updates (> GPS_STALE_TIMEOUT)
        - Ambulance heartbeat drops (> AMBULANCE_HEARTBEAT_TIMEOUT)
        - Traffic Master / Slave response timeouts (> SIGNAL_RESPONSE_TIMEOUT)
        """
        now_dt = datetime.utcnow()

        # 1. Check Ambulances
        for amb_id, amb in list(cls._ambulance_health.items()):
            # A. Heartbeat timeout
            if amb.get("last_heartbeat"):
                hb_age = (now_dt - datetime.fromisoformat(amb["last_heartbeat"])).total_seconds()
                if hb_age > AMBULANCE_HEARTBEAT_TIMEOUT and amb.get("esp32") != HealthState.OFFLINE:
                    amb["esp32"] = HealthState.OFFLINE
                    amb["overall_health"] = HealthState.OFFLINE
                    sev = IncidentSeverity.CRITICAL if amb.get("emergency_active") else IncidentSeverity.HIGH
                    await cls.create_incident(
                        incident_type=IncidentType.AMBULANCE_OFFLINE,
                        severity=sev,
                        source=f"Ambulance:{amb_id}",
                        ambulance_id=amb_id,
                        trip_id=amb.get("current_trip_id"),
                        description=f"Ambulance {amb_id} communication lost ({round(hb_age)}s since last heartbeat).",
                        details={
                            "lastHeartbeat": amb["last_heartbeat"],
                            "emergencyActive": amb.get("emergency_active"),
                            "lastKnownLocation": amb.get("last_location"),
                        }
                    )

            # B. GPS Stale timeout
            if amb.get("last_gps_update"):
                gps_age = (now_dt - datetime.fromisoformat(amb["last_gps_update"])).total_seconds()
                if gps_age > GPS_STALE_TIMEOUT and amb.get("gps") != GpsState.GPS_STALE:
                    amb["gps"] = GpsState.GPS_STALE
                    sev = IncidentSeverity.HIGH if amb.get("emergency_active") else IncidentSeverity.WARNING
                    await cls.create_incident(
                        incident_type=IncidentType.GPS_STALE,
                        severity=sev,
                        source=f"Ambulance:{amb_id}",
                        ambulance_id=amb_id,
                        trip_id=amb.get("current_trip_id"),
                        description=f"GPS telemetry from ambulance {amb_id} is stale ({round(gps_age)}s ago).",
                        details={"lastValidLocation": amb.get("last_location"), "ageSec": round(gps_age)}
                    )

        # 2. Check Junction Controllers
        for j_id, junc in list(cls._junction_health.items()):
            if junc.get("last_communication"):
                comm_age = (now_dt - datetime.fromisoformat(junc["last_communication"])).total_seconds()
                if comm_age > SIGNAL_RESPONSE_TIMEOUT and junc.get("traffic_master") != HealthState.OFFLINE:
                    junc["traffic_master"] = HealthState.OFFLINE
                    junc["overall_health"] = HealthState.FAILED
                    await cls.create_incident(
                        incident_type=IncidentType.TRAFFIC_MASTER_OFFLINE,
                        severity=IncidentSeverity.HIGH,
                        source=f"Junction:{j_id}",
                        junction_id=j_id,
                        description=f"Traffic Master controller at junction {j_id} is OFFLINE ({round(comm_age)}s timeout).",
                        details={"lastResponse": junc["last_communication"], "timeoutSec": SIGNAL_RESPONSE_TIMEOUT}
                    )

        # 3. Check Registered Junctions in Database for STALE / OFFLINE Status
        try:
            active_juncs = await db.junctions.find({"active": True}).to_list(length=300)
            for junc_doc in active_juncs:
                j_id = junc_doc.get("junction_id")
                curr_status = junc_doc.get("status", "OFFLINE")
                last_hb = junc_doc.get("last_heartbeat")
                if not last_hb:
                    if curr_status != "OFFLINE":
                        await db.junctions.update_one({"junction_id": j_id}, {"$set": {"status": "OFFLINE"}})
                        await broadcaster.broadcast("junction:status_updated", {
                            "junction_id": j_id,
                            "status": "OFFLINE",
                            "last_heartbeat": None
                        })
                    continue

                try:
                    hb_time = datetime.fromisoformat(last_hb)
                    if hb_time.tzinfo is not None:
                        hb_time = hb_time.replace(tzinfo=None)
                    hb_age = (now_dt - hb_time).total_seconds()

                    new_status = None
                    if hb_age > 30.0 and curr_status != "OFFLINE":
                        new_status = "OFFLINE"
                    elif 10.0 < hb_age <= 30.0 and curr_status in ("ONLINE", "ACTIVE"):
                        new_status = "STALE"

                    if new_status and new_status != curr_status:
                        await db.junctions.update_one({"junction_id": j_id}, {"$set": {"status": new_status}})
                        await broadcaster.broadcast("junction:status_updated", {
                            "junction_id": j_id,
                            "status": new_status,
                            "last_heartbeat": last_hb,
                            "heartbeat_age_sec": round(hb_age, 1)
                        })
                        logger.warning("Junction %s transitioned from %s to %s (heartbeat age: %.1fs)", j_id, curr_status, new_status, hb_age)
                except Exception as parse_err:
                    logger.debug("Failed parsing heartbeat for junction %s: %s", j_id, parse_err)
        except Exception as j_err:
            logger.debug("Error checking junction timeouts: %s", j_err)

        # 4. Auto-cancel abandoned/stale ACTIVE emergency sessions & release corridor locks
        try:
            active_trips = await db.trips.find({"status": "ACTIVE"}).to_list(length=100)
            for trip_doc in active_trips:
                t_id = str(trip_doc["_id"])
                last_loc = trip_doc.get("lastLocation") or {}
                last_ts_ms = last_loc.get("timestamp")
                last_dt = None
                if last_ts_ms:
                    try:
                        last_dt = datetime.utcfromtimestamp(float(last_ts_ms) / 1000.0)
                    except Exception:
                        last_dt = None
                if not last_dt:
                    updated_at = trip_doc.get("updatedAt") or trip_doc.get("startedAt")
                    if isinstance(updated_at, datetime):
                        last_dt = updated_at
                    elif isinstance(updated_at, str):
                        try:
                            last_dt = datetime.fromisoformat(updated_at.replace("Z", "+00:00")).replace(tzinfo=None)
                        except Exception:
                            last_dt = None
                if not last_dt:
                    continue

                idle_sec = (now_dt - last_dt).total_seconds()
                if idle_sec > STALE_TRIP_AUTO_CANCEL_SEC:
                    await db.trips.update_one(
                        {"_id": trip_doc["_id"], "status": "ACTIVE"},
                        {"$set": {
                            "status": "CANCELLED",
                            "emergencyActive": False,
                            "completedAt": now_dt,
                            "completionReason": "AUTO_CANCELLED_TIMEOUT",
                            "updatedAt": now_dt,
                        }},
                    )
                    try:
                        from app.services.corridor_intelligence_service import CorridorIntelligenceService
                        await CorridorIntelligenceService.handle_route_deviation(t_id, [])
                    except Exception:
                        pass
                    await db.junction_reservations.update_many(
                        {"trip_id": t_id, "status": {"$in": ["RESERVED", "ACTIVE_CROSSING", "QUEUED"]}},
                        {"$set": {"status": "RELEASED", "cleared_at": now_dt, "updated_at": now_dt}},
                    )
                    amb_num = trip_doc.get("ambulanceNumber")
                    if amb_num:
                        await db.ambulances.update_many(
                            {"$or": [{"vehicleNumber": amb_num}, {"ambulanceId": amb_num}]},
                            {"$set": {"status": "Available", "updatedAt": now_dt}},
                        )
                    await cls.record_trip_timeline(
                        trip_id=t_id,
                        event_name="AUTO_CANCELLED_TIMEOUT",
                        severity="WARNING",
                        description=f"Emergency session auto-cancelled after {int(idle_sec)}s of telemetry silence; corridor signals released.",
                        metadata={"idleSeconds": int(idle_sec), "ambulanceNumber": amb_num},
                    )
                    await broadcaster.broadcast("trip:auto_cancelled", {
                        "tripId": t_id,
                        "ambulanceNumber": amb_num,
                        "reason": "AUTO_CANCELLED_TIMEOUT",
                        "idleSeconds": int(idle_sec),
                    }, target_trip_id=t_id)
        except Exception as trip_err:
            logger.debug("Error checking stale active trips: %s", trip_err)

        # 5. Detect unacknowledged LoRa-queued hardware commands (> LORA_ACK_TIMEOUT)
        try:
            pending_cmds = await db.hardware_commands.find(
                {"status": {"$in": ["DISPATCHED", "DISPATCHED_QUEUED", "QUEUED"]}}
            ).sort("dispatched_at", -1).limit(50).to_list(length=50)
            for cmd in pending_cmds:
                disp = cmd.get("dispatched_at")
                if not disp:
                    continue
                try:
                    disp_dt = datetime.fromisoformat(str(disp).replace("Z", "+00:00")).replace(tzinfo=None)
                except Exception:
                    continue
                age = (now_dt - disp_dt).total_seconds()
                if age > LORA_ACK_TIMEOUT:
                    j_id = cmd.get("junction_id", "UNKNOWN")
                    await db.hardware_commands.update_one(
                        {"_id": cmd["_id"]},
                        {"$set": {"status": "ACK_TIMEOUT"}},
                    )
                    await cls.create_incident(
                        incident_type=IncidentType.LORA_COMMUNICATION_FAILURE,
                        severity=IncidentSeverity.HIGH,
                        source=f"LoRa:{j_id}",
                        junction_id=j_id,
                        description=f"LoRa command {cmd.get('command')} to junction {j_id} unacknowledged after {round(age, 1)}s.",
                        details={"command_id": cmd.get("command_id"), "timeoutSec": LORA_ACK_TIMEOUT},
                    )
        except Exception as lora_err:
            logger.debug("Error checking LoRa command ACKs: %s", lora_err)

    # =================================================================
    # 5. TRIP TIMELINE RECORDER
    # =================================================================
    @classmethod
    async def record_trip_timeline(
        cls,
        trip_id: str,
        event_name: str,
        severity: str = "INFO",
        description: str = "",
        metadata: Optional[Dict[str, Any]] = None,
    ):
        """Chronologically logs all events and incidents for an emergency trip."""
        entry = {
            "trip_id": trip_id,
            "timestamp": datetime.utcnow().isoformat(),
            "event_name": event_name,
            "severity": severity,
            "description": description,
            "metadata": metadata or {},
        }
        await db.trip_timelines.insert_one(entry)
        await broadcaster.broadcast("trip:timeline_entry", entry)

    # =================================================================
    # 6. SUMMARY STATS (Admin Dashboard Real-Time View)
    # =================================================================
    @classmethod
    async def get_system_health_summary(cls) -> Dict[str, Any]:
        """Provides instant high-level diagnostic counts for the Admin Dashboard."""
        # Query database for registered devices & junctions
        total_signals = await db.junctions.count_documents({})
        active_incidents = await db.incidents.find({
            "status": {"$in": [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING]}
        }).sort("timestamp", -1).to_list(100)

        # Count incident categories
        sig_failures = sum(1 for i in active_incidents if i.get("type") in {IncidentType.SIGNAL_COMMUNICATION_FAILURE, IncidentType.RESTORE_ACK_TIMEOUT})
        data_losses = sum(1 for i in active_incidents if i.get("type") == IncidentType.SIGNAL_DATA_LOSS)
        restore_failures = sum(1 for i in active_incidents if i.get("type") in {IncidentType.SIGNAL_RESTORATION_FAILURE, IncidentType.SIGNAL_STATE_MISMATCH})
        ctrl_failures = sum(1 for i in active_incidents if i.get("type") in {IncidentType.TRAFFIC_MASTER_OFFLINE, IncidentType.TRAFFIC_SLAVE_OFFLINE})

        # Calculate component health states
        healthy_signals = max(0, total_signals - (sig_failures + restore_failures))
        failed_signals = sig_failures + restore_failures

        # Check DB & Cloud connectivity
        db_healthy = True
        try:
            await db.command("ping")
        except Exception:
            db_healthy = False

        ambulances_list = list(cls._ambulance_health.values())
        active_emergencies = sum(1 for a in ambulances_list if a.get("emergency_active"))

        return {
            "systemStatus": "DEGRADED" if len(active_incidents) > 0 else "HEALTHY",
            "activeEmergencies": active_emergencies,
            "components": {
                "backend": "HEALTHY",
                "database": "HEALTHY" if db_healthy else "FAILED",
                "websocket": "HEALTHY",
                "trafficMasterTotal": total_signals,
                "trafficMasterHealthy": max(0, total_signals - ctrl_failures),
                "trafficSlaveTotal": total_signals,
                "trafficSlaveHealthy": max(0, total_signals - ctrl_failures),
            },
            "signals": {
                "total": total_signals,
                "healthy": healthy_signals,
                "warning": 1 if data_losses > 0 else 0,
                "failed": failed_signals,
                "offline": ctrl_failures,
            },
            "todayIncidents": {
                "total": len(active_incidents),
                "signalFailures": sig_failures,
                "dataLossEvents": data_losses,
                "restorationFailures": restore_failures,
                "controllerFailures": ctrl_failures,
            },
            "activeIncidents": active_incidents[:10],
            "ambulances": ambulances_list,
        }

