from pydantic import BaseModel, Field, ConfigDict
from typing import Dict, Optional, Any
from datetime import datetime

class Approach(BaseModel):
    signal_id: str = Field(..., description="Signal identifier, e.g. SIG-N-001")
    latitude: float = Field(..., description="Latitude of the approach signal point")
    longitude: float = Field(..., description="Longitude of the approach signal point")

class DirectionalLightState(BaseModel):
    red: bool = Field(True, description="Physical Red LED status")
    yellow: bool = Field(False, description="Physical Yellow LED status")
    green: bool = Field(False, description="Physical Green LED status")
    blue: bool = Field(False, description="Physical Blue Emergency Indicator status")
    last_change: Optional[str] = Field(None, description="ISO timestamp of last output transition")

class DeviceHealth(BaseModel):
    rssi: Optional[int] = Field(-65, description="LoRa/WiFi signal strength in dBm")
    vcc: Optional[float] = Field(3.3, description="Operating voltage")
    uptime_sec: Optional[int] = Field(0, description="Device uptime in seconds")
    fault: Optional[str] = Field(None, description="Hardware fault description if any")
    verification_mode: Optional[str] = Field("CONTROLLER_FEEDBACK", description="Feedback mode: PIN_READBACK or CONTROLLER_FEEDBACK")

class HardwareTelemetryIn(BaseModel):
    junction_id: str = Field(..., description="Unique identifier for the junction, e.g. JUNC-001")
    hardware_device_id: str = Field(..., description="ESP32 hardware ID, e.g. ESP32-JUNC-001")
    sequence_num: int = Field(..., description="Monotonically increasing sequence number")
    timestamp_ms: Optional[int] = Field(None, description="Device timestamp in milliseconds")
    operating_mode: str = Field("NORMAL_CYCLE", description="NORMAL_CYCLE, EMERGENCY_PREEMPTION, ALL_RED_CLEARANCE, MANUAL_OVERRIDE, FAIL_SAFE_FLASH")
    reported_states: Dict[str, DirectionalLightState] = Field(..., description="Exact physical states for north, east, south, west")
    device_health: Optional[DeviceHealth] = Field(default_factory=DeviceHealth)
    raw_packet: Optional[str] = Field(None, description="Raw LoRa/serial ASCII packet if transmitted via radio gateway")

class SignalCommandIn(BaseModel):
    command: str = Field(..., description="PREEMPT_EMERGENCY, RESTORE_NORMAL, ALL_RED, MANUAL_HOLD")
    approach: Optional[str] = Field(None, description="north, east, south, west approach direction")
    duration_sec: Optional[int] = Field(30, description="Emergency hold duration in seconds")
    reason: Optional[str] = Field("Authorized Operator Action", description="Audit or operational reason")
    requested_by: Optional[str] = Field(None, description="Username or role requesting the action")

class JunctionSchema(BaseModel):
    junction_id: str = Field(..., description="Unique identifier for the junction, e.g., JUNC-001")
    name: str = Field(..., description="Human readable name for the junction")
    area: str = Field(..., description="Geographic area or neighbourhood of the junction")
    latitude: float = Field(..., description="Center latitude of the intersection")
    longitude: float = Field(..., description="Center longitude of the intersection")
    hardware_device_id: str = Field("ESP32-JUNC-001", description="Registered ESP32 Hardware Device ID")
    activation_radius_m: int = Field(500, ge=0, description="Radius in meters within which the ambulance requests priority")
    active: bool = Field(True, description="Whether this junction participates in Green Corridor")
    status: str = Field("OFFLINE", description="Hardware connectivity: ONLINE, OFFLINE, STALE, EMERGENCY")
    operating_mode: str = Field("NORMAL_CYCLE", description="Operating mode: NORMAL_CYCLE, EMERGENCY_PREEMPTION, ALL_RED_CLEARANCE, MANUAL_OVERRIDE, FAIL_SAFE_FLASH")
    last_heartbeat: Optional[str] = Field(None, description="ISO timestamp of last received hardware packet")
    last_sequence_num: int = Field(0, description="Last received sequence number from ESP32")
    reported_states: Dict[str, DirectionalLightState] = Field(
        default_factory=lambda: {
            "north": DirectionalLightState(red=True, yellow=False, green=False, blue=False),
            "east": DirectionalLightState(red=True, yellow=False, green=False, blue=False),
            "south": DirectionalLightState(red=True, yellow=False, green=False, blue=False),
            "west": DirectionalLightState(red=True, yellow=False, green=False, blue=False),
        },
        description="Exact physical LED output state for each direction"
    )
    device_health: Optional[DeviceHealth] = Field(default_factory=DeviceHealth)
    approaches: Dict[str, Approach] = Field(
        ..., description="Mapping of directions (north/east/south/west) to their signal configuration"
    )

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "junction_id": "JUNC-001",
                "name": "Ramaswamy Circle",
                "area": "Central Mysuru",
                "latitude": 12.2958,
                "longitude": 76.6394,
                "hardware_device_id": "ESP32-JUNC-001",
                "activation_radius_m": 500,
                "active": True,
                "status": "ONLINE",
                "operating_mode": "NORMAL_CYCLE",
                "approaches": {
                    "north": {"signal_id": "SIG-N-001", "latitude": 12.2968, "longitude": 76.6394},
                    "east": {"signal_id": "SIG-E-001", "latitude": 12.2958, "longitude": 76.6404},
                    "south": {"signal_id": "SIG-S-001", "latitude": 12.2948, "longitude": 76.6394},
                    "west": {"signal_id": "SIG-W-001", "latitude": 12.2958, "longitude": 76.6384}
                }
            }
        }
    )
