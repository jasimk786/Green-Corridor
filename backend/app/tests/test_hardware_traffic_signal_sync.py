# -*- coding: utf-8 -*-
"""Comprehensive Hardware Traffic Signal Synchronization Test Suite

Tests the complete physical hardware-to-software map telemetry path:
1. All four directions RED initialization.
2. North changes RED to GREEN.
3. North changes to GREEN + BLUE (Emergency Priority Indicator).
4. North returns to normal operation.
5. East changes to YELLOW and then GREEN.
6. Multiple rapid signal changes with sequence number progression.
7. Communication interruption & stale/offline heartbeat detection.
8. ESP32 reboot detection and sequence recovery.
9. Duplicate and out-of-order message rejection.
10. Deterministic safety interlocks (preventing conflicting greens).
11. Multiple junctions connected simultaneously with independent states.
12. Hardware fault reporting and audit logging.
13. Raw LoRa ASCII packet decoding.
14. Authorized software-to-hardware command dispatching.
"""

import pytest
import asyncio
from datetime import datetime, timezone, timedelta
from httpx import AsyncClient, ASGITransport
from app.main import app
from app.database.mongodb import db
from app.utils.security import create_token
from app.services.system_health_service import SystemHealthService


def get_tmc_token():
    return create_token({"user_id": "test-tmc-operator", "id": "test-tmc-operator", "email": "tmc@greencorridor.org", "role": "tmc-operator"})


@pytest.mark.asyncio
async def test_complete_hardware_traffic_signal_sync_lifecycle():
    """
    Executes the entire 12-scenario lifecycle test in a unified sequence,
    verifying end-to-end synchronization between physical ESP32 and software map.
    """
    # -------------------------------------------------------------
    # SETUP: Seed Test Junctions in Database
    # -------------------------------------------------------------
    await db.junctions.delete_many({"junction_id": {"$in": ["TEST-JUNC-001", "TEST-JUNC-002"]}})

    junc1 = {
        "junction_id": "TEST-JUNC-001",
        "name": "Test Mission Hospital Junction",
        "area": "Central Mysore",
        "latitude": 12.2958,
        "longitude": 76.6394,
        "hardware_device_id": "ESP32-TEST-001",
        "activation_radius_m": 500,
        "active": True,
        "status": "OFFLINE",
        "operating_mode": "NORMAL_CYCLE",
        "last_heartbeat": None,
        "last_sequence_num": 0,
        "reported_states": {
            "north": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": None},
            "east": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": None},
            "south": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": None},
            "west": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": None},
        },
        "device_health": {"rssi": -65, "vcc": 3.3, "uptime_sec": 0, "fault": None},
        "approaches": {
            "north": {"signal_id": "SIG-N-001", "latitude": 12.2968, "longitude": 76.6394},
            "east": {"signal_id": "SIG-E-001", "latitude": 12.2958, "longitude": 76.6404},
            "south": {"signal_id": "SIG-S-001", "latitude": 12.2948, "longitude": 76.6394},
            "west": {"signal_id": "SIG-W-001", "latitude": 12.2958, "longitude": 76.6384},
        },
    }

    junc2 = {
        "junction_id": "TEST-JUNC-002",
        "name": "Test Ramaswamy Circle",
        "area": "South Mysore",
        "latitude": 12.2858,
        "longitude": 76.6294,
        "hardware_device_id": "ESP32-TEST-002",
        "activation_radius_m": 500,
        "active": True,
        "status": "OFFLINE",
        "operating_mode": "NORMAL_CYCLE",
        "last_heartbeat": None,
        "last_sequence_num": 0,
        "reported_states": {
            "north": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": None},
            "east": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": None},
            "south": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": None},
            "west": {"red": True, "yellow": False, "green": False, "blue": False, "last_change": None},
        },
        "approaches": {
            "north": {"signal_id": "SIG-N-002", "latitude": 12.2868, "longitude": 76.6294},
            "east": {"signal_id": "SIG-E-002", "latitude": 12.2858, "longitude": 76.6304},
            "south": {"signal_id": "SIG-S-002", "latitude": 12.2848, "longitude": 76.6294},
            "west": {"signal_id": "SIG-W-002", "latitude": 12.2858, "longitude": 76.6284},
        },
    }

    await db.junctions.insert_many([junc1, junc2])

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            # -------------------------------------------------------------
            # SCENARIO 1: ALL FOUR DIRECTIONS RED
            # -------------------------------------------------------------
            res1 = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 1,
                    "operating_mode": "ALL_RED_CLEARANCE",
                    "reported_states": {
                        "north": {"red": True, "yellow": False, "green": False, "blue": False},
                        "east": {"red": True, "yellow": False, "green": False, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                    "device_health": {"rssi": -62, "vcc": 3.31, "uptime_sec": 5, "verification_mode": "PIN_READBACK"},
                },
            )
            assert res1.status_code == 200
            assert res1.json()["status"] == "ACCEPTED"
            j1 = await db.junctions.find_one({"junction_id": "TEST-JUNC-001"})
            assert j1["reported_states"]["north"]["red"] is True
            assert j1["reported_states"]["east"]["red"] is True
            assert j1["reported_states"]["south"]["red"] is True
            assert j1["reported_states"]["west"]["red"] is True

            # -------------------------------------------------------------
            # SCENARIO 2: NORTH CHANGES RED TO GREEN
            # -------------------------------------------------------------
            res2 = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 2,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        "north": {"red": False, "yellow": False, "green": True, "blue": False},
                        "east": {"red": True, "yellow": False, "green": False, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert res2.status_code == 200
            j2 = await db.junctions.find_one({"junction_id": "TEST-JUNC-001"})
            assert j2["reported_states"]["north"]["green"] is True
            assert j2["reported_states"]["north"]["red"] is False
            assert j2["reported_states"]["east"]["red"] is True

            # -------------------------------------------------------------
            # SCENARIO 3: NORTH CHANGES TO GREEN + BLUE (EMERGENCY PRIORITY)
            # -------------------------------------------------------------
            res3 = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 3,
                    "operating_mode": "EMERGENCY_PREEMPTION",
                    "reported_states": {
                        "north": {"red": False, "yellow": False, "green": True, "blue": True},
                        "east": {"red": True, "yellow": False, "green": False, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert res3.status_code == 200
            assert res3.json()["effective_status"] == "EMERGENCY"
            j3 = await db.junctions.find_one({"junction_id": "TEST-JUNC-001"})
            assert j3["status"] == "EMERGENCY"
            assert j3["reported_states"]["north"]["green"] is True
            assert j3["reported_states"]["north"]["blue"] is True
            assert j3["reported_states"]["east"]["blue"] is False

            # -------------------------------------------------------------
            # SCENARIO 4: RESTORE NORMAL CYCLE
            # -------------------------------------------------------------
            res4 = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 4,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        "north": {"red": True, "yellow": False, "green": False, "blue": False},
                        "east": {"red": True, "yellow": False, "green": False, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert res4.status_code == 200
            assert res4.json()["effective_status"] == "ONLINE"

            # -------------------------------------------------------------
            # SCENARIO 5: EAST CHANGES TO YELLOW AND THEN GREEN
            # -------------------------------------------------------------
            res5_y = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 5,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        "north": {"red": True, "yellow": False, "green": False, "blue": False},
                        "east": {"red": False, "yellow": True, "green": False, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert res5_y.status_code == 200

            res5_g = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 6,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        "north": {"red": True, "yellow": False, "green": False, "blue": False},
                        "east": {"red": False, "yellow": False, "green": True, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert res5_g.status_code == 200
            j5 = await db.junctions.find_one({"junction_id": "TEST-JUNC-001"})
            assert j5["reported_states"]["east"]["green"] is True

            # -------------------------------------------------------------
            # SCENARIO 6: DUPLICATE & OUT-OF-ORDER PACKET REJECTION
            # -------------------------------------------------------------
            # Exact duplicate of sequence #6
            dup = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 6,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        "north": {"red": True, "yellow": False, "green": False, "blue": False},
                        "east": {"red": False, "yellow": False, "green": True, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert dup.status_code == 200
            assert dup.json()["status"] == "DUPLICATE_IGNORED"

            # Out-of-order sequence #3 (< #6)
            stale = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 3,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        "north": {"red": True, "yellow": False, "green": False, "blue": False},
                        "east": {"red": True, "yellow": False, "green": False, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert stale.status_code == 200
            assert stale.json()["status"] == "STALE_REJECTED"

            # -------------------------------------------------------------
            # SCENARIO 7: HARDWARE REBOOT RECOVERY
            # -------------------------------------------------------------
            # Advance to sequence #150
            await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 150,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        "north": {"red": True, "yellow": False, "green": False, "blue": False},
                        "east": {"red": True, "yellow": False, "green": False, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )

            # Reboot occurs: sequence resets to #1
            reboot = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 1,
                    "operating_mode": "ALL_RED_CLEARANCE",
                    "reported_states": {
                        "north": {"red": True, "yellow": False, "green": False, "blue": False},
                        "east": {"red": True, "yellow": False, "green": False, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert reboot.status_code == 200
            assert reboot.json()["status"] == "ACCEPTED"

            # -------------------------------------------------------------
            # SCENARIO 8: DETERMINISTIC SAFETY INTERLOCK (CONFLICTING GREENS)
            # -------------------------------------------------------------
            fault_res = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 10,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        # North and East BOTH GREEN!
                        "north": {"red": False, "yellow": False, "green": True, "blue": False},
                        "east": {"red": False, "yellow": False, "green": True, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert fault_res.status_code == 200
            assert fault_res.json()["effective_status"] == "FAULT"
            audit_log = await db.audit_logs.find_one({"action": "CONFLICTING_GREENS_DETECTED"})
            assert audit_log is not None

            # -------------------------------------------------------------
            # SCENARIO 9: MULTIPLE JUNCTIONS REPORTING SIMULTANEOUSLY
            # -------------------------------------------------------------
            res_j1 = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 20,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        "north": {"red": False, "yellow": False, "green": True, "blue": False},
                        "east": {"red": True, "yellow": False, "green": False, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert res_j1.status_code == 200

            res_j2 = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-002",
                    "hardware_device_id": "ESP32-TEST-002",
                    "sequence_num": 1,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        "north": {"red": True, "yellow": False, "green": False, "blue": False},
                        "east": {"red": True, "yellow": False, "green": False, "blue": False},
                        "south": {"red": False, "yellow": False, "green": True, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                },
            )
            assert res_j2.status_code == 200
            db_j1 = await db.junctions.find_one({"junction_id": "TEST-JUNC-001"})
            db_j2 = await db.junctions.find_one({"junction_id": "TEST-JUNC-002"})
            assert db_j1["reported_states"]["north"]["green"] is True
            assert db_j2["reported_states"]["south"]["green"] is True

            # -------------------------------------------------------------
            # SCENARIO 10: RAW LORA ASCII PACKET PARSING
            # -------------------------------------------------------------
            raw_lora = "!JUNC,TEST-JUNC-001,ESP32-TEST-001,35,NORMAL_CYCLE,1000,0100,0010,0001,-65,3.31,1800#"
            res_lora = await ac.post(
                "/api/junctions/telemetry",
                json={
                    "junction_id": "TEST-JUNC-001",
                    "hardware_device_id": "ESP32-TEST-001",
                    "sequence_num": 35,
                    "operating_mode": "NORMAL_CYCLE",
                    "reported_states": {
                        "north": {"red": True, "yellow": False, "green": False, "blue": False},
                        "east": {"red": True, "yellow": False, "green": False, "blue": False},
                        "south": {"red": True, "yellow": False, "green": False, "blue": False},
                        "west": {"red": True, "yellow": False, "green": False, "blue": False},
                    },
                    "raw_packet": raw_lora,
                },
            )
            assert res_lora.status_code == 200
            j_lora = await db.junctions.find_one({"junction_id": "TEST-JUNC-001"})
            assert j_lora["reported_states"]["west"]["blue"] is True

            # -------------------------------------------------------------
            # SCENARIO 11: AUTHORIZED SOFTWARE-TO-HARDWARE COMMAND
            # -------------------------------------------------------------
            token = get_tmc_token()
            headers = {"Authorization": f"Bearer {token}"}
            cmd_res = await ac.post(
                "/api/junctions/TEST-JUNC-001/command",
                headers=headers,
                json={
                    "command": "PREEMPT_EMERGENCY",
                    "approach": "north",
                    "duration_sec": 30,
                    "reason": "Authorized Emergency Preemption Lifecycle Test",
                },
            )
            assert cmd_res.status_code == 200
            data_cmd = cmd_res.json()
            assert data_cmd["status"] == "COMMAND_DISPATCHED"
            saved_cmd = await db.hardware_commands.find_one({"command_id": data_cmd["command_id"]})
            assert saved_cmd is not None
            assert saved_cmd["command"] == "PREEMPT_EMERGENCY"

            # -------------------------------------------------------------
            # SCENARIO 12: HEARTBEAT WATCHDOG STALE & OFFLINE DETECTION
            # -------------------------------------------------------------
            # Mark heartbeat as 20s old -> STALE
            stale_iso = (datetime.now(timezone.utc) - timedelta(seconds=20)).isoformat()
            await db.junctions.update_one(
                {"junction_id": "TEST-JUNC-001"},
                {"$set": {"last_heartbeat": stale_iso, "status": "ONLINE"}}
            )
            await SystemHealthService.run_health_watchdog()
            j_stale = await db.junctions.find_one({"junction_id": "TEST-JUNC-001"})
            assert j_stale["status"] == "STALE"

            # Mark heartbeat as 40s old -> OFFLINE
            offline_iso = (datetime.now(timezone.utc) - timedelta(seconds=40)).isoformat()
            await db.junctions.update_one(
                {"junction_id": "TEST-JUNC-001"},
                {"$set": {"last_heartbeat": offline_iso, "status": "STALE"}}
            )
            await SystemHealthService.run_health_watchdog()
            j_offline = await db.junctions.find_one({"junction_id": "TEST-JUNC-001"})
            assert j_offline["status"] == "OFFLINE"

    finally:
        # Cleanup test junctions
        await db.junctions.delete_many({"junction_id": {"$in": ["TEST-JUNC-001", "TEST-JUNC-002"]}})
