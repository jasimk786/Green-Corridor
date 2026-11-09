import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app
from app.utils.security import create_token

@pytest.fixture
def auth_token():
    return create_token({"id": "test-tmc-operator", "email": "tmc@greencorridor.org", "role": "tmc"})

@pytest.mark.asyncio
async def test_ai_status_endpoint_is_public():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.get("/api/ai/status")
        assert resp.status_code == 200
        data = resp.json()
        assert "configured" in data
        assert data["safety_mode"] == "STRICT_READ_ONLY_ADVISORY"
        assert data["hardware_isolation"] is True

@pytest.mark.asyncio
async def test_ai_chat_requires_auth():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/ai/chat", json={"query": "Test", "role": "tmc"})
        assert resp.status_code == 401

@pytest.mark.asyncio
async def test_ai_chat_authenticated_response(auth_token):
    headers = {"Authorization": f"Bearer {auth_token}"}
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post(
            "/api/ai/chat",
            json={"query": "What is the status of active ambulances?", "role": "tmc"},
            headers=headers
        )
        assert resp.status_code == 200
        data = resp.json()
        assert "answer" in data
        assert len(data["answer"]) > 0
        assert "source" in data
        assert data["source"] in ("GEMINI_AI", "SYSTEM_TELEMETRY")
        assert "suggested_questions" in data
        assert "disclaimer" in data

@pytest.mark.asyncio
async def test_ai_traffic_summary(auth_token):
    headers = {"Authorization": f"Bearer {auth_token}"}
    payload = {
        "routeLabel": "MG Road Corridor",
        "distanceKm": 4.8,
        "durationMin": 9.2,
        "congestionLevel": "MODERATE",
        "trafficHotspots": [{"name": "Ramaswamy Circle"}],
        "alternativeRoutes": []
    }
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/ai/traffic-summary", json=payload, headers=headers)
        assert resp.status_code == 200
        data = resp.json()
        assert "analysis" in data
        assert data["route_label"] == "MG Road Corridor"

@pytest.mark.asyncio
async def test_ai_explain_incident(auth_token):
    headers = {"Authorization": f"Bearer {auth_token}"}
    payload = {
        "incident": {
            "alertType": "ROUTE_DEVIATION",
            "ambulanceNumber": "KA-09-EM-108",
            "severity": "HIGH",
            "message": "Vehicle diverged 520m from path",
            "deviationKm": 0.52
        }
    }
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.post("/api/ai/explain-incident", json=payload, headers=headers)
        assert resp.status_code == 200
        data = resp.json()
        assert "explanation" in data
        assert "severity" in data

@pytest.mark.asyncio
async def test_ai_generate_report(auth_token):
    headers = {"Authorization": f"Bearer {auth_token}"}
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        resp = await ac.get("/api/ai/reports/daily", headers=headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["report_type"] == "daily"
        assert "metrics" in data
        assert "content" in data
