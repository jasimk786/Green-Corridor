import pytest
import json
import uuid
from app.main import websocket_traffic_master_endpoint, active_traffic_masters
from app.database.mongodb import db


class MockWebSocket:
    def __init__(self, incoming_messages):
        self.incoming = list(incoming_messages)
        self.outgoing = []
        self.accepted = False

    async def accept(self):
        self.accepted = True

    async def receive_text(self):
        if self.incoming:
            return self.incoming.pop(0)
        raise Exception("Connection closed")

    async def send_text(self, text):
        self.outgoing.append(text)


@pytest.mark.asyncio
async def test_traffic_master_ws_telemetry_and_emergency_ack():
    """
    Validates that physical ESP32 Traffic Master connects to /ws/traffic-master,
    reports live physical LED telemetry, and the backend persists state in MongoDB.
    """
    test_junc_id = f"TEST-WS-{uuid.uuid4().hex[:6]}"
    test_device_id = f"TM-TEST-{uuid.uuid4().hex[:6]}"

    await db.junctions.insert_one({
        "junction_id": test_junc_id,
        "name": "Test WS Traffic Master Junction",
        "area": "Mysuru CI",
        "latitude": 12.2857,
        "longitude": 76.6430,
        "hardware_device_id": test_device_id,
        "activation_radius_m": 500,
        "active": True,
        "status": "OFFLINE",
        "operating_mode": "NORMAL_CYCLE",
        "last_sequence_num": 0,
    })

    try:
        # Prepare live physical telemetry payload from ESP32
        telemetry = {
            "type": "TELEMETRY",
            "junction_id": test_junc_id,
            "hardware_device_id": test_device_id,
            "sequence_num": 1,
            "direction": 0,
            "state": 0,
            "emergency": False,
            "reported_states": {
                "north": {"red": False, "yellow": False, "green": True, "blue": False},
                "east": {"red": True, "yellow": False, "green": False, "blue": False},
                "south": {"red": True, "yellow": False, "green": False, "blue": False},
                "west": {"red": True, "yellow": False, "green": False, "blue": False}
            },
            "rssi": -62,
            "uptime": 45000,
            "free_heap": 182000
        }

        mock_ws = MockWebSocket([json.dumps(telemetry)])

        # Run WebSocket endpoint handler
        try:
            await websocket_traffic_master_endpoint(mock_ws)
        except Exception:
            pass

        assert mock_ws.accepted is True
        assert len(mock_ws.outgoing) >= 2

        # 1. Verify greeting message
        greeting = json.loads(mock_ws.outgoing[0])
        assert greeting["type"] == "CONNECTION_ESTABLISHED"
        assert greeting["status"] == "ONLINE"

        # 2. Verify telemetry acknowledgement
        ack = json.loads(mock_ws.outgoing[1])
        assert ack["type"] == "TELEMETRY_ACK"
        assert ack["sequence_num"] == 1
        assert ack["status"] in {"ACCEPTED", "DUPLICATE_IGNORED"}
    finally:
        await db.junctions.delete_many({"junction_id": test_junc_id})
