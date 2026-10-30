# -*- coding: utf-8 -*-
"""Comprehensive Test Suite for Problem Statements & Acceptance Limit System"""
import asyncio
import os
import sys

# Ensure backend root is in sys.path
sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))

from httpx import AsyncClient, ASGITransport
from app.main import app
from app.database.mongodb import db


async def run_tests():
    print("=" * 60)
    print("STARTING TEST SUITE: PROBLEM STATEMENTS & DOMAIN LIMIT SYSTEM")
    print("=" * 60)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Step 0: Health check
        res = await client.get("/")
        assert res.status_code == 200, f"Health check failed: {res.text}"
        print("[PASS] Backend health check OK")

        # Step 1: Clean test problem statements
        await db.problem_statements.delete_many({"code": {"$regex": "^TEST-PS-"}})
        print("[PASS] Cleaned test data")

        # Step 2: Admin creates a problem statement with limit = 3
        test_ps = {
            "code": "TEST-PS-001",
            "title": "Automated Corridor Routing Test",
            "description": "A test problem statement for emergency corridor routing with acceptance limit 3.",
            "domain": "Smart Transportation & Logistics",
            "max_limit": 3,
            "sponsor": "Urban Transit Lab",
            "difficulty": "Hard",
            "tags": ["Corridor", "Testing"],
            "is_active": True
        }
        res = await client.post("/api/problem-statements", json=test_ps)
        assert res.status_code == 201, f"Failed to create PS: {res.text}"
        created = res.json()
        assert created["code"] == "TEST-PS-001"
        assert created["max_limit"] == 3
        assert created["selected_count"] == 0
        assert created["is_limit_reached"] is False
        assert created["available_slots"] == 3
        print(f"[PASS] Created Problem Statement '{created['code']}' with Limit = 3, Domain = '{created['domain']}'")

        # Step 3: Team 1 (Valid domain) selects PS
        team1 = {
            "team_id": "test-team-1",
            "team_name": "GridWarriors",
            "team_domain": "Smart Transportation & Logistics"
        }
        res = await client.post("/api/problem-statements/TEST-PS-001/select", json=team1)
        assert res.status_code == 200, f"Team 1 select failed: {res.text}"
        data = res.json()["statement"]
        assert data["selected_count"] == 1
        assert data["available_slots"] == 2
        assert data["is_limit_reached"] is False
        print(f"[PASS] Team 1 ('{team1['team_name']}') selected -> Count: 1/3")

        # Step 4: Team with WRONG domain tries to select (Domain Mismatch)
        wrong_domain_team = {
            "team_id": "test-team-wrong",
            "team_name": "HealthGuardians",
            "team_domain": "Healthcare & MedTech"
        }
        res = await client.post("/api/problem-statements/TEST-PS-001/select", json=wrong_domain_team)
        assert res.status_code == 400, f"Expected 400 for domain mismatch, got: {res.status_code}"
        assert "Domain Mismatch" in res.json()["detail"]
        print(f"[PASS] Wrong domain team ('{wrong_domain_team['team_name']}') rejected with Domain Mismatch: {res.json()['detail']}")

        # Step 5: Team 2 (Valid domain) selects PS
        team2 = {
            "team_id": "test-team-2",
            "team_name": "SignalMasters",
            "team_domain": "Smart Transportation & Logistics"
        }
        res = await client.post("/api/problem-statements/TEST-PS-001/select", json=team2)
        assert res.status_code == 200, f"Team 2 select failed: {res.text}"
        data = res.json()["statement"]
        assert data["selected_count"] == 2
        assert data["available_slots"] == 1
        assert data["is_limit_reached"] is False
        print(f"[PASS] Team 2 ('{team2['team_name']}') selected -> Count: 2/3")

        # Step 6: Team 3 (Valid domain) selects PS (Reaching Limit!)
        team3 = {
            "team_id": "test-team-3",
            "team_name": "ApexRiders",
            "team_domain": "Smart Transportation & Logistics"
        }
        res = await client.post("/api/problem-statements/TEST-PS-001/select", json=team3)
        assert res.status_code == 200, f"Team 3 select failed: {res.text}"
        data = res.json()["statement"]
        assert data["selected_count"] == 3
        assert data["available_slots"] == 0
        assert data["is_limit_reached"] is True
        print(f"[PASS] Team 3 ('{team3['team_name']}') selected -> Count: 3/3 (LIMIT REACHED)")

        # Step 7: Team 4 tries to select when limit is already reached -> MUST FAIL with 400
        team4 = {
            "team_id": "test-team-4",
            "team_name": "TransitNinjas",
            "team_domain": "Smart Transportation & Logistics"
        }
        res = await client.post("/api/problem-statements/TEST-PS-001/select", json=team4)
        assert res.status_code == 400, f"Expected 400 for limit reached, got: {res.status_code}"
        assert "Acceptance Limit Reached" in res.json()["detail"]
        print(f"[PASS] Team 4 rejected because limit 3/3 is reached: {res.json()['detail']}")

        # Step 8: Duplicate selection test (Team 1 tries again)
        res = await client.post("/api/problem-statements/TEST-PS-001/select", json=team1)
        assert res.status_code == 400
        print("[PASS] Duplicate team selection prevented")

        # Step 9: Admin increases limit from 3 to 4
        res = await client.put("/api/problem-statements/TEST-PS-001", json={"max_limit": 4})
        assert res.status_code == 200
        updated = res.json()
        assert updated["max_limit"] == 4
        assert updated["selected_count"] == 3
        assert updated["available_slots"] == 1
        assert updated["is_limit_reached"] is False
        print("[PASS] Admin updated limit from 3 to 4 -> Problem statement is re-enabled with 1 slot available!")

        # Step 10: Now Team 4 tries again -> MUST SUCCEED now that limit was increased!
        res = await client.post("/api/problem-statements/TEST-PS-001/select", json=team4)
        assert res.status_code == 200
        assert res.json()["statement"]["selected_count"] == 4
        assert res.json()["statement"]["is_limit_reached"] is True
        print(f"[PASS] Team 4 successfully selected after admin increased limit -> Count: 4/4")

        # Step 11: Admin resets selections
        res = await client.post("/api/problem-statements/TEST-PS-001/reset")
        assert res.status_code == 200
        reset_data = res.json()["statement"]
        assert reset_data["selected_count"] == 0
        assert reset_data["is_limit_reached"] is False
        assert reset_data["available_slots"] == 4
        print("[PASS] Admin reset selections -> Count reset to 0/4")

        # Step 12: Seed endpoint test
        res = await client.post("/api/problem-statements/seed")
        assert res.status_code == 200
        print(f"[PASS] Seeding demo problem statements succeeded: {res.json()['message']}")

        # Step 13: List problem statements with domain filter
        res = await client.get("/api/problem-statements?domain=Healthcare%20%26%20MedTech")
        assert res.status_code == 200
        health_ps = res.json()
        assert len(health_ps) >= 1
        print(f"[PASS] Filtered by domain 'Healthcare & MedTech' -> found {len(health_ps)} statements")

        # Clean up test PS
        await db.problem_statements.delete_many({"code": {"$regex": "^TEST-PS-"}})
        print("[PASS] Cleaned up temporary test data")

    print("=" * 60)
    print("ALL 13 BACKEND TEST CASES PASSED WITH 0 ERRORS!")
    print("=" * 60)


if __name__ == "__main__":
    asyncio.run(run_tests())
