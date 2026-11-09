from contextlib import asynccontextmanager
import os
import logging
from pathlib import Path
from dotenv import load_dotenv

# Ensure .env is loaded before importing application modules
load_dotenv(Path(__file__).resolve().parents[1] / '.env')
load_dotenv()

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
import asyncio
from pydantic import BaseModel
from typing import Dict, Optional, Any
import uuid
import json
from fastapi.middleware.cors import CORSMiddleware
from app.auth.auth_routes import router as auth_router, legacy_router as auth_legacy_router
from app.junction_routes import router as junction_router
from app.users.user_routes import router as admin_router
from app.trips.trip_routes import router as trip_router
from app.maps.map_routes import router as map_router
from app.onboarding.onboarding_routes import router as onboarding_router
from app.operations_routes import router as operations_router
from app.mo_routes import router as mo_router
from app.middleware.auth_middleware import JWTAuthMiddleware
from app.database.mongodb import db
from datetime import datetime
import os
import logging

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting Green Corridor Backend...")
    try:
        await db.users.create_index("email", unique=True)
        for coll in [db.admins, db.tmc_users, db.medical_officers, db.drivers]:
            await coll.create_index("email", unique=True, sparse=True)
            await coll.create_index("username", unique=True, sparse=True)

        await db.drivers.create_index("driverId", unique=True, sparse=True)

        await db.trips.create_index([("status", 1), ("startedAt", -1)])
        from app.services.multi_ambulance_coordination_service import MultiAmbulanceCoordinationService
        await MultiAmbulanceCoordinationService.initialize_indexes()
        await db.trip_locations.create_index([("tripId", 1), ("timestamp", -1)])
        await db.users.create_index("username", unique=True, sparse=True)
        await db.users.create_index("driverId", unique=True, sparse=True)
        try:
            await db.hospitals.create_index("registrationNumber", unique=True, sparse=True)
        except Exception:
            try:
                await db.hospitals.drop_index("registrationNumber_1")
                await db.hospitals.create_index("registrationNumber", unique=True, sparse=True)
            except Exception:
                pass
        logger.info("Green Corridor database indexes initialized successfully!")
    except Exception as e:
        logger.warning(f"Database index creation deferred on startup: {e}")

    # Seed default traffic signal junctions if missing and purge corrupt documents
    try:
        from app.junction_routes import seed_default_junctions
        await seed_default_junctions()
        logger.info("Green Corridor default traffic signal junctions verified and seeded successfully!")
    except Exception as junc_err:
        logger.warning(f"Default junction seeding deferred on startup: {junc_err}")

    # Launch System Health background watchdog loop (runs every 3.0 seconds)
    watchdog_task = None
    async def _health_watchdog_loop():
        from app.services.system_health_service import SystemHealthService
        while True:
            try:
                await asyncio.sleep(3.0)
                await SystemHealthService.run_health_watchdog()
            except asyncio.CancelledError:
                break
            except Exception as w_err:
                logger.error("Health watchdog error: %s", w_err)

    watchdog_task = asyncio.create_task(_health_watchdog_loop())
    logger.info("Green Corridor System Health Watchdog started!")
    logger.info("Green Corridor Backend started successfully!")

    yield

    if watchdog_task and not watchdog_task.done():
        watchdog_task.cancel()
        try:
            await watchdog_task
        except asyncio.CancelledError:
            pass
    logger.info("Green Corridor Backend shutdown complete.")

app = FastAPI(
    title="Green Corridor Backend",
    description="Smart Traffic Management System for Emergency Vehicles.",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan
)

origins = [
    "http://localhost:3000",
    "http://localhost:5173",
    "http://localhost:5174",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5174",
    "https://green-corridor-henna.vercel.app",
]

frontend_url = os.getenv("FRONTEND_URL", "")
if frontend_url:
    origins.append(frontend_url)

extra_origins = os.getenv("ADDITIONAL_CORS_ORIGINS", "")
if extra_origins:
    origins.extend([o.strip() for o in extra_origins.split(",") if o.strip()])

origins = list(dict.fromkeys(origins))

app.add_middleware(JWTAuthMiddleware)

# CORS must be added AFTER JWTAuthMiddleware so it becomes the outermost layer in FastAPI
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"https?://([a-zA-Z0-9-]+\.)*(vercel\.app|onrender\.com|ngrok-free\.app|ngrok\.io|localhost)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["*"],
    expose_headers=["*"],
    max_age=600,
)


app.include_router(auth_router)
app.include_router(auth_legacy_router)
app.include_router(junction_router)
app.include_router(admin_router)
app.include_router(trip_router)
app.include_router(map_router)
app.include_router(onboarding_router)
app.include_router(operations_router)
app.include_router(mo_router)
from app.route_routes import router as route_router
app.include_router(route_router)
from app.notification_routes import router as notification_router
app.include_router(notification_router)
from app.problem_statement_routes import router as problem_statement_router
app.include_router(problem_statement_router)
from app.realtime.event_broadcaster import router as realtime_router
app.include_router(realtime_router)
from app.health_routes import router as health_router
app.include_router(health_router)
from app.routers.ai_router import router as ai_router
app.include_router(ai_router)


# Startup and background tasks now handled via FastAPI lifespan


@app.get("/", tags=["Health"])
async def root():
    return {"status": "Backend running", "service": "Green Corridor", "version": "1.0.0"}


@app.get("/health", tags=["Health"])
async def health_check():
    return {"status": "healthy", "database": "connected", "service": "Green Corridor"}


@app.get("/api/admin/devices", tags=["Admin"])
async def get_devices(request: Request):
    from app.users.user_routes import _require_admin
    _require_admin(request)
    """Return registered hardware devices."""
    try:
        docs = await db.devices.find().to_list(length=100)
        from app.utils.serializers import doc_to_dict
        return [doc_to_dict(d) for d in docs]
    except Exception:
        return []


@app.post("/api/emergency/ambulance/update", tags=["Hardware"])
async def ambulance_hardware_update(payload: dict):
    """
    Direct endpoint for ESP32 ambulance transmitter unit.
    Accepts telemetry/emergency states from hardware and updates active trip and device inventory.
    """
    device_id = str(payload.get("id") or "ESP32-AMB-001")
    is_emergency = bool(payload.get("emergency", False))
    lat = payload.get("lat")
    lon = payload.get("lon")
    now_iso = datetime.utcnow().isoformat()

    # 1. Update/Upsert device in db.devices so it shows in Admin Devices
    await db.devices.update_one(
        {"deviceId": device_id},
        {
            "$set": {
                "deviceId": device_id,
                "type": "Ambulance Transmitter (ESP32)",
                "status": "online",
                "emergencyMode": is_emergency,
                "lastCommunication": now_iso,
                "latitude": lat,
                "longitude": lon,
                "speed": payload.get("speed", 0.0),
                "heading": payload.get("heading", 0),
                "ip": payload.get("ip"),
            }
        },
        upsert=True,
    )

    # 2. If an active trip exists, link and update it!
    active_trip = await db.trips.find_one({"status": "ACTIVE"})
    if active_trip:
        update_fields = {
            "lastLocationUpdate": now_iso,
            "hardwareDeviceId": device_id,
        }
        if lat is not None and lon is not None:
            update_fields["currentLocation"] = {"latitude": lat, "longitude": lon}
            update_fields["latitude"] = lat
            update_fields["longitude"] = lon

            # Record location history
            await db.trip_locations.insert_one({
                "tripId": str(active_trip["_id"]),
                "latitude": lat,
                "longitude": lon,
                "timestamp": int(datetime.utcnow().timestamp() * 1000),
                "source": "esp32-hardware",
            })

        if is_emergency:
            update_fields["emergencyActive"] = True
            update_fields["emergencyLastAlertAt"] = now_iso
            update_fields["emergencyLastReason"] = "ESP32 physical button / emergency mode"

        await db.trips.update_one({"_id": active_trip["_id"]}, {"$set": update_fields})

        # Evaluate Corridor Intelligence & Preemption
        corridor_status = None
        if lat is not None and lon is not None:
            try:
                from app.services.corridor_intelligence_service import CorridorIntelligenceService
                corridor_status = await CorridorIntelligenceService.evaluate_ambulance_progress(
                    trip=active_trip,
                    latitude=float(lat),
                    longitude=float(lon),
                    speed_kmh=float(payload.get("speed", 0.0) or 0.0),
                    heading=int(payload.get("heading", 0) or 0)
                )
            except Exception as ce:
                logger.error("Corridor intelligence error on HTTP hardware update: %s", ce)

    return {
        "status": "success",
        "emergency": is_emergency,
        "recordedAt": now_iso,
        "activeTripLinked": active_trip is not None,
        "corridorStatus": corridor_status,
    }


@app.websocket("/ws/ambulance")
async def websocket_ambulance_endpoint(websocket: WebSocket):
    """
    Bi-directional real-time WebSocket connection for ESP32 Ambulance Hardware.
    Streams GPS coordinates, speed, heading, and emergency triggers continuously.
    """
    await websocket.accept()
    logger.info("Ambulance ESP32 hardware connected via WebSocket (/ws/ambulance)")
    try:
        from app.realtime.event_broadcaster import broadcaster
        while True:
            data_str = await websocket.receive_text()
            if not data_str:
                continue
            try:
                payload = json.loads(data_str)
            except Exception:
                continue

            device_id = str(payload.get("id") or "ESP32-AMB-001")
            is_emergency = bool(payload.get("emergency", False))
            lat = payload.get("lat")
            lon = payload.get("lon")
            speed = float(payload.get("speed", 0.0) or 0.0)
            heading = int(payload.get("heading", 0) or 0)
            now_iso = datetime.utcnow().isoformat()

            # Update device state in MongoDB
            await db.devices.update_one(
                {"deviceId": device_id},
                {
                    "$set": {
                        "deviceId": device_id,
                        "type": "Ambulance Unit (ESP32 WebSocket)",
                        "status": "online",
                        "emergencyMode": is_emergency,
                        "lastCommunication": now_iso,
                        "latitude": lat,
                        "longitude": lon,
                        "speed": speed,
                        "heading": heading,
                    }
                },
                upsert=True,
            )

            # Link with active emergency trip if ongoing
            active_trip = await db.trips.find_one({"status": "ACTIVE"})
            trip_id = str(active_trip["_id"]) if active_trip else None

            if active_trip and lat is not None and lon is not None:
                update_fields = {
                    "lastLocationUpdate": now_iso,
                    "hardwareDeviceId": device_id,
                    "currentLocation": {"latitude": lat, "longitude": lon},
                    "latitude": lat,
                    "longitude": lon,
                }

                await db.trip_locations.insert_one({
                    "tripId": trip_id,
                    "latitude": lat,
                    "longitude": lon,
                    "timestamp": int(datetime.utcnow().timestamp() * 1000),
                    "source": "esp32-websocket",
                })

                if is_emergency:
                    update_fields["emergencyActive"] = True
                    update_fields["emergencyLastAlertAt"] = now_iso
                    update_fields["emergencyLastReason"] = "ESP32 hardware emergency button (WebSocket)"

                await db.trips.update_one({"_id": active_trip["_id"]}, {"$set": update_fields})

                # Broadcast live location instantly to all connected dashboards on Vercel
                await broadcaster.broadcast("ambulance_location", {
                    "tripId": trip_id,
                    "latitude": lat,
                    "longitude": lon,
                    "speed": speed,
                    "heading": heading,
                    "emergencyMode": is_emergency,
                    "timestamp": now_iso,
                })

                if is_emergency:
                    await broadcaster.broadcast("emergency_alert", {
                        "tripId": trip_id,
                        "reason": "Ambulance hardware physical emergency toggle",
                        "timestamp": now_iso,
                    })

                # Evaluate Corridor Intelligence & 500m Preemption
                corridor_res = {}
                try:
                    from app.services.corridor_intelligence_service import CorridorIntelligenceService
                    corridor_res = await CorridorIntelligenceService.evaluate_ambulance_progress(
                        trip=active_trip,
                        latitude=lat,
                        longitude=lon,
                        speed_kmh=speed,
                        heading=heading
                    )
                except Exception as ce:
                    logger.error("Corridor intelligence error on WebSocket update: %s", ce)

                # Acknowledge back to ESP32 with live corridor instruction
                await websocket.send_text(json.dumps({
                    "status": "ok",
                    "corridor_active": True,
                    "trip_id": trip_id,
                    "current_junction": corridor_res.get("currentJunctionName"),
                    "distance_to_next_m": corridor_res.get("distanceToNextJunctionM"),
                    "approach": corridor_res.get("approachDirection"),
                    "signal_state": corridor_res.get("signalState"),
                    "lights": corridor_res.get("signalLights"),
                    "priority_status": corridor_res.get("priorityStatus"),
                    "conflict_status": corridor_res.get("conflictStatus"),
                }))
            else:
                await websocket.send_text(json.dumps({
                    "status": "ok",
                    "corridor_active": False,
                }))

    except WebSocketDisconnect:
        logger.info("Ambulance ESP32 hardware disconnected from WebSocket.")
    except Exception as e:
        logger.warning(f"Ambulance WebSocket stream error: {e}")


# =====================================================================
# TRAFFIC MASTER ESP32 WEBSOCKET & EMERGENCY HARDWARE HANDSHAKE
# =====================================================================
active_traffic_masters: Dict[str, WebSocket] = {}
pending_emergency_acks: Dict[str, asyncio.Future] = {}


@app.websocket("/ws/traffic-master")
async def websocket_traffic_master_endpoint(websocket: WebSocket):
    """
    Persistent bi-directional WebSocket connection for physical Traffic Master ESP32.
    - Receives live controller registration and state acknowledgements.
    - Pushes real-time EMERGENCY preemption commands to change physical LED signals and buzzer.
    """
    await websocket.accept()
    controller_id = f"TM-{uuid.uuid4().hex[:4].upper()}"
    active_traffic_masters[controller_id] = websocket
    logger.info("Traffic Master ESP32 connected: %s (/ws/traffic-master)", controller_id)

    try:
        # Send initial connection confirmation
        await websocket.send_text(json.dumps({
            "type": "CONNECTION_ESTABLISHED",
            "controller_id": controller_id,
            "status": "ONLINE"
        }))

        while True:
            data_str = await websocket.receive_text()
            if not data_str:
                continue

            try:
                msg = json.loads(data_str)
            except Exception:
                continue

            msg_type = msg.get("type")
            amb_id = str(msg.get("ambulance_id") or "ANY")

            # Check if this is an EMERGENCY_ACK from physical ESP32
            if msg_type in {"EMERGENCY_ACK", "PRIORITY_ACK"}:
                logger.info("Received EMERGENCY_ACK from Traffic Master for ambulance: %s", amb_id)
                # Resolve pending future for this ambulance if waiting
                if amb_id in pending_emergency_acks and not pending_emergency_acks[amb_id].done():
                    pending_emergency_acks[amb_id].set_result(msg)
                # Also resolve generic future if waiting on "ANY"
                if "ANY" in pending_emergency_acks and not pending_emergency_acks["ANY"].done():
                    pending_emergency_acks["ANY"].set_result(msg)

                # Broadcast emergency priority state to live software map
                try:
                    from app.junction_routes import ingest_hardware_telemetry
                    from app.models.junction_schema import HardwareTelemetryIn
                    target_dir = msg.get("direction", 0)
                    dirs = ["north", "east", "south", "west"]
                    em_states = {
                        d: {"red": idx != target_dir, "yellow": False, "green": idx == target_dir, "blue": True}
                        for idx, d in enumerate(dirs)
                    }
                    await ingest_hardware_telemetry(HardwareTelemetryIn(
                        junction_id=msg.get("junction_id") or "001",
                        hardware_device_id=msg.get("hardware_device_id") or controller_id,
                        sequence_num=int(msg.get("sequence_num") or msg.get("seq") or 999),
                        operating_mode="EMERGENCY_PREEMPTION",
                        reported_states=em_states,
                        device_health={"hardware_fault": False, "rssi_dbm": msg.get("rssi", -60)}
                    ))
                except Exception as ex:
                    logger.debug("Automatic emergency map sync note: %s", ex)

            elif msg_type in {"TELEMETRY", "STATUS", "SIGNAL_UPDATE"} or "reported_states" in msg:
                # Ingest real-time physical LED state reported from ESP32 into MongoDB & broadcast to MapLibre
                try:
                    from app.junction_routes import ingest_hardware_telemetry
                    from app.models.junction_schema import HardwareTelemetryIn
                    
                    junc_id = msg.get("junction_id") or "001"
                    dev_id = msg.get("hardware_device_id") or msg.get("device_id") or controller_id
                    seq_num = int(msg.get("sequence_num") or msg.get("seq") or 1)
                    op_mode = msg.get("operating_mode") or ("EMERGENCY_PREEMPTION" if msg.get("emergency") else "NORMAL_CYCLE")
                    
                    rep_states = msg.get("reported_states")
                    if not rep_states:
                        # Auto-map from directional indices if lightweight telemetry
                        d = int(msg.get("direction", 0))
                        s = int(msg.get("state", 0))
                        em = bool(msg.get("emergency", False))
                        em_dir = int(msg.get("emergency_direction", d))
                        
                        dirs = ["north", "east", "south", "west"]
                        rep_states = {}
                        for idx, dir_name in enumerate(dirs):
                            if em:
                                rep_states[dir_name] = {
                                    "red": idx != em_dir,
                                    "yellow": False,
                                    "green": idx == em_dir,
                                    "blue": True
                                }
                            else:
                                rep_states[dir_name] = {
                                    "red": idx != d or s == 2,
                                    "yellow": idx == d and s == 1,
                                    "green": idx == d and s == 0,
                                    "blue": False
                                }
                    
                    res = await ingest_hardware_telemetry(HardwareTelemetryIn(
                        junction_id=junc_id,
                        hardware_device_id=dev_id,
                        sequence_num=seq_num,
                        operating_mode=op_mode,
                        reported_states=rep_states,
                        device_health=msg.get("device_health", {
                            "rssi_dbm": msg.get("rssi", -65),
                            "uptime_ms": msg.get("uptime", 0),
                            "free_heap_bytes": msg.get("free_heap", 180000),
                            "hardware_fault": False
                        })
                    ))
                    await websocket.send_text(json.dumps({
                        "type": "TELEMETRY_ACK",
                        "sequence_num": seq_num,
                        "status": res.get("status")
                    }))
                except Exception as ex:
                    logger.warning("Error ingesting telemetry from %s: %s", controller_id, ex)

            elif msg_type == "HEARTBEAT":
                await websocket.send_text(json.dumps({
                    "type": "HEARTBEAT_ACK",
                    "time": datetime.utcnow().isoformat()
                }))

    except WebSocketDisconnect:
        logger.info("Traffic Master ESP32 disconnected: %s", controller_id)
    except Exception as e:
        logger.warning("Traffic Master WebSocket error (%s): %s", controller_id, e)
    finally:
        active_traffic_masters.pop(controller_id, None)


class EmergencyCommandPayload(BaseModel):
    ambulance_id: str = "AMB001"
    emergency: bool = True
    timestamp: Optional[int] = None
    trip_id: Optional[str] = None


@app.post("/api/trip/emergency-command")
async def handle_emergency_command(payload: EmergencyCommandPayload):
    """
    Direct Driver Software -> Render -> Traffic Master ESP32 -> Signal -> ACK Flow.
    1. Validates ambulance ID.
    2. Broadcasts emergency command to connected physical Traffic Master ESP32(s).
    3. Awaits physical acknowledgement (EMERGENCY_ACK) up to 5.0 seconds.
    4. Returns exact physical status to Driver Software.
    """
    amb_id = payload.ambulance_id.strip() or "AMB001"
    now_ts = payload.timestamp or int(datetime.utcnow().timestamp() * 1000)

    # Check if any Traffic Master ESP32 is currently connected
    if not active_traffic_masters:
        logger.warning("No Traffic Master ESP32 connected to backend (/ws/traffic-master)")
        return {
            "status": "CONTROLLER_NOT_RESPONDING",
            "message": "Traffic Controller Not Responding (No ESP32 connected)",
            "priority_granted": False,
            "emergency": payload.emergency,
            "ambulance_id": amb_id,
            "timestamp": now_ts,
        }

    # Prepare command for ESP32
    command = {
        "type": "EMERGENCY" if payload.emergency else "EMERGENCY_CLEAR",
        "ambulance_id": amb_id,
        "emergency": payload.emergency,
        "timestamp": now_ts,
    }

    # Create a Future to wait for physical ACK from ESP32
    loop = asyncio.get_running_loop()
    ack_future = loop.create_future()
    pending_emergency_acks[amb_id] = ack_future

    try:
        # Send command to all connected Traffic Masters
        command_json = json.dumps(command)
        dead_controllers = []
        for c_id, ws in list(active_traffic_masters.items()):
            try:
                await ws.send_text(command_json)
                logger.info("Dispatched emergency command to Traffic Master %s: %s", c_id, command_json)
            except Exception as e:
                logger.warning("Failed sending command to %s: %s", c_id, e)
                dead_controllers.append(c_id)

        for c_id in dead_controllers:
            active_traffic_masters.pop(c_id, None)

        if not active_traffic_masters:
            return {
                "status": "CONTROLLER_NOT_RESPONDING",
                "message": "Traffic Controller Not Responding",
                "priority_granted": False,
                "emergency": payload.emergency,
                "ambulance_id": amb_id,
                "timestamp": now_ts,
            }

        # Await physical acknowledgement with a 5.0 second timeout
        try:
            ack_msg = await asyncio.wait_for(ack_future, timeout=5.0)
            logger.info("Physical ACK verified from ESP32: %s", ack_msg)
            return {
                "status": "ACKNOWLEDGED",
                "message": "Signal Priority Granted",
                "priority_granted": True,
                "controller_status": ack_msg.get("status", "EMERGENCY_ACTIVE"),
                "ambulance_id": amb_id,
                "timestamp": now_ts,
            }
        except asyncio.TimeoutError:
            logger.warning("Traffic Master ESP32 did not acknowledge within 5.0s timeout")
            return {
                "status": "CONTROLLER_NOT_RESPONDING",
                "message": "Traffic Controller Not Responding",
                "priority_granted": False,
                "emergency": payload.emergency,
                "ambulance_id": amb_id,
                "timestamp": now_ts,
            }

    finally:
        pending_emergency_acks.pop(amb_id, None)
