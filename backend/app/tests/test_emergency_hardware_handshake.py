# -*- coding: utf-8 -*-
"""Unit Tests for Emergency Hardware Handshake:
Driver Software -> FastAPI Backend -> Traffic Master ESP32 -> Signal -> ACK -> Software
"""

import asyncio
import json
import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app, active_traffic_masters


@pytest.mark.asyncio
async def test_emergency_controller_not_responding_when_disconnected():
    """Verify that if no Traffic Master ESP32 is connected, it does NOT falsely grant priority."""
    active_traffic_masters.clear()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post("/api/trip/emergency-command", json={
            "ambulance_id": "AMB001",
            "emergency": True,
            "timestamp": 1234567890
        })

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "CONTROLLER_NOT_RESPONDING"
    assert data["priority_granted"] is False
    assert "Not Responding" in data["message"]


@pytest.mark.asyncio
async def test_emergency_handshake_success_with_esp32_ack():
    """Verify that when Traffic Master ESP32 receives command and sends ACK, priority is granted."""
    # Mock WebSocket connection from ESP32
    class MockEsp32WebSocket:
        def __init__(self):
            self.sent_messages = []

        async def send_text(self, text):
            self.sent_messages.append(text)
            msg = json.loads(text)
            # Simulate physical ESP32 executing command on LEDs and returning EMERGENCY_ACK
            if msg.get("type") == "EMERGENCY":
                from app.main import pending_emergency_acks
                amb_id = msg.get("ambulance_id")
                await asyncio.sleep(0.05)
                if amb_id in pending_emergency_acks and not pending_emergency_acks[amb_id].done():
                    pending_emergency_acks[amb_id].set_result({
                        "type": "EMERGENCY_ACK",
                        "ambulance_id": amb_id,
                        "status": "EMERGENCY_ACTIVE"
                    })

    mock_ws = MockEsp32WebSocket()
    active_traffic_masters["TM-TEST-01"] = mock_ws

    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            response = await client.post("/api/trip/emergency-command", json={
                "ambulance_id": "AMB001",
                "emergency": True,
                "timestamp": 1234567890
            })

        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "ACKNOWLEDGED"
        assert data["priority_granted"] is True
        assert data["controller_status"] == "EMERGENCY_ACTIVE"
        assert len(mock_ws.sent_messages) == 1
        sent_cmd = json.loads(mock_ws.sent_messages[0])
        assert sent_cmd["type"] == "EMERGENCY"
        assert sent_cmd["ambulance_id"] == "AMB001"

    finally:
        active_traffic_masters.pop("TM-TEST-01", None)
