import asyncio
import httpx
from datetime import datetime
import json
import sys

BASE_URL = "http://localhost:8000"
PASSWORD = "Test@1234"

actors = [
    {"name": "Admin", "identifier": "admin", "role": "admin", "extra": {}},
    {"name": "TMC Operator", "identifier": "tmc_operator", "role": "tmc-operator", "extra": {}},
    {"name": "TMC Supervisor", "identifier": "tmc_supervisor", "role": "tmc-supervisor", "extra": {}},
    {"name": "Medical Officer", "identifier": "medical_officer", "role": "medical-officer", "extra": {}},
    {"name": "Driver", "identifier": "DRV-001", "role": "driver", "extra": {"ambulanceId": "AMB-001"}},
]

async def run_diagnostics():
    async with httpx.AsyncClient(base_url=BASE_URL, timeout=10.0) as client:
        print("="*60)
        print("GREEN CORRIDOR - ALL ACTORS & FEATURES DIAGNOSTIC SUITE")
        print("="*60)

        # 0. Health check
        h = await client.get("/health")
        print(f"Health Check: {h.status_code} - {h.text}")

        tokens = {}
        users = {}

        # 1. Test Login for all actors
        print("\n--- 1. AUTHENTICATION TEST FOR ALL ACTORS ---")
        for actor in actors:
            payload = {
                "email": actor["identifier"],
                "username": actor["identifier"],
                "driverId": actor["identifier"],
                "password": PASSWORD,
                "role": actor["role"],
                **actor["extra"]
            }
            res = await client.post("/api/auth/login", json=payload)
            if res.status_code == 200:
                data = res.json()
                tokens[actor["name"]] = data["token"]
                users[actor["name"]] = data["user"]
                print(f"  [PASS] {actor['name']}: Logged in successfully. ID={data['user']['id']}, Role={data['user']['role']}")
            else:
                print(f"  [FAIL] {actor['name']}: Login failed ({res.status_code}) -> {res.text}")

        # 2. Test Admin Endpoints
        print("\n--- 2. ADMIN ENDPOINTS TEST ---")
        admin_token = tokens.get("Admin")
        if admin_token:
            headers = {"Authorization": f"Bearer {admin_token}"}
            endpoints = [
                ("GET", "/api/admin/pending-drivers"),
                ("GET", "/api/admin/approved-drivers"),
                ("GET", "/api/admin/tmc-users"),
                ("GET", "/api/admin/medical-officers"),
                ("GET", "/api/admin/trip-logs"),
                ("GET", "/api/admin/live-ambulances"),
                ("GET", "/api/admin/devices"),
                ("GET", "/api/admin/audit-logs"),
                ("GET", "/api/admin/hospitals"),
                ("GET", "/api/problem-statements"),
                ("GET", "/api/junctions"),
            ]
            for method, ep in endpoints:
                if method == "GET":
                    r = await client.get(ep, headers=headers)
                print(f"  Admin {method} {ep}: Status {r.status_code} ({'PASS' if r.status_code in [200, 201] else 'FAIL'})")
                if r.status_code not in [200, 201]:
                    print(f"    Error: {r.text[:200]}")

        # 3. Test TMC Operator Endpoints
        print("\n--- 3. TMC OPERATOR ENDPOINTS TEST ---")
        tmc_token = tokens.get("TMC Operator")
        if tmc_token:
            headers = {"Authorization": f"Bearer {tmc_token}"}
            endpoints = [
                ("GET", "/api/tmc/stats"),
                ("GET", "/api/tmc/pending-hospitals"),
                ("GET", "/api/tmc/verified-hospitals"),
                ("GET", "/api/junctions"),
                ("GET", "/api/admin/live-ambulances"),
            ]
            for method, ep in endpoints:
                if method == "GET":
                    r = await client.get(ep, headers=headers)
                print(f"  TMC Op {method} {ep}: Status {r.status_code} ({'PASS' if r.status_code in [200, 201] else 'FAIL'})")
                if r.status_code not in [200, 201]:
                    print(f"    Error: {r.text[:200]}")

        # 4. Test TMC Supervisor Endpoints
        print("\n--- 4. TMC SUPERVISOR ENDPOINTS TEST ---")
        sup_token = tokens.get("TMC Supervisor")
        if sup_token:
            headers = {"Authorization": f"Bearer {sup_token}"}
            endpoints = [
                ("GET", "/api/tmc/stats"),
                ("GET", "/api/tmc/pending-hospitals"),
                ("GET", "/api/tmc/verified-hospitals"),
                ("GET", "/api/tmc/medical-officers"),
                ("GET", "/api/junctions"),
            ]
            for method, ep in endpoints:
                if method == "GET":
                    r = await client.get(ep, headers=headers)
                print(f"  TMC Sup {method} {ep}: Status {r.status_code} ({'PASS' if r.status_code in [200, 201] else 'FAIL'})")
                if r.status_code not in [200, 201]:
                    print(f"    Error: {r.text[:200]}")

        # 5. Test Medical Officer Endpoints
        print("\n--- 5. MEDICAL OFFICER ENDPOINTS TEST ---")
        mo_token = tokens.get("Medical Officer")
        if mo_token:
            headers = {"Authorization": f"Bearer {mo_token}"}
            endpoints = [
                ("GET", "/api/medical-officer/hospitals"),
                ("GET", "/api/medical-officer/ambulances"),
                ("GET", "/api/medical-officer/drivers"),
                ("GET", "/api/medical-officer/pending-drivers"),
                ("GET", "/api/admin/live-ambulances"),
            ]
            for method, ep in endpoints:
                if method == "GET":
                    r = await client.get(ep, headers=headers)
                print(f"  MO {method} {ep}: Status {r.status_code} ({'PASS' if r.status_code in [200, 201] else 'FAIL'})")
                if r.status_code not in [200, 201]:
                    print(f"    Error: {r.text[:200]}")

        # 6. Test Driver Endpoints (Trip Lifecycle)
        print("\n--- 6. DRIVER ENDPOINTS & TRIP LIFECYCLE TEST ---")
        drv_token = tokens.get("Driver")
        drv_user = users.get("Driver")
        if drv_token and drv_user:
            headers = {"Authorization": f"Bearer {drv_token}"}
            
            # Check junctions and hospitals accessible to driver
            r_junc = await client.get("/api/junctions", headers=headers)
            print(f"  Driver GET /api/junctions: Status {r_junc.status_code} ({'PASS' if r_junc.status_code == 200 else 'FAIL'})")

            # Check nearby hospitals endpoint
            r_nearby = await client.get("/api/map/nearby-hospitals?latitude=12.3000&longitude=76.6400", headers=headers)
            print(f"  Driver GET /api/map/nearby-hospitals: Status {r_nearby.status_code} ({'PASS' if r_nearby.status_code == 200 else 'FAIL'})")
            nearby_list = r_nearby.json() if r_nearby.status_code == 200 else []
            print(f"    Found {len(nearby_list)} verified hospital(s) nearby: {[h['name'] for h in nearby_list]}")

            # Get target hospital
            target_hosp = nearby_list[0] if nearby_list else {"id": "6a95b172c148ba373b7a44f2", "name": "Mission Hospital", "address": "1 Main Street"}
            hosp_id = target_hosp.get("id") or target_hosp.get("_id")
            hosp_name = target_hosp.get("name", "Mission Hospital")

            start_payload = {
                "hospitalId": hosp_id,
                "hospitalName": hosp_name,
                "latitude": 12.3000,
                "longitude": 76.6400,
                "destinationLatitude": float(target_hosp.get("latitude", 12.320427)),
                "destinationLongitude": float(target_hosp.get("longitude", 76.6500703)),
                "routeDistanceKm": 3.2,
                "routeEtaMin": 6.5,
                "ambulanceNumber": "KA-09-EM-108",
                "driverId": drv_user["id"],
                "driverName": drv_user["name"],
            }
            r_start = await client.post("/api/trip/start", json=start_payload, headers=headers)
            print(f"  Driver POST /api/trip/start: Status {r_start.status_code} ({'PASS' if r_start.status_code in [200, 201] else 'FAIL'})")
            trip_data = r_start.json()
            trip_id = trip_data.get("tripId") or trip_data.get("id") or trip_data.get("_id")
            print(f"    Trip Start Result: tripId={trip_id}")

            if trip_id:
                # Test location update
                loc_payload = {
                    "tripId": str(trip_id),
                    "latitude": 12.3050,
                    "longitude": 76.6420,
                    "timestamp": int(datetime.utcnow().timestamp() * 1000),
                    "gpsAccuracyM": 5.0,
                    "batteryLevel": 95.0,
                    "signalType": "4g"
                }
                r_loc = await client.post("/api/trip/location", json=loc_payload, headers=headers)
                print(f"  Driver POST /api/trip/location: Status {r_loc.status_code} ({'PASS' if r_loc.status_code == 200 else 'FAIL'})")

                # Test manual emergency alert
                alert_payload = {
                    "tripId": str(trip_id),
                    "reason": "Critical cardiac emergency",
                    "latitude": 12.3050,
                    "longitude": 76.6420
                }
                r_alert = await client.post("/api/trip/manual-alert", json=alert_payload, headers=headers)
                print(f"  Driver POST /api/trip/manual-alert: Status {r_alert.status_code} ({'PASS' if r_alert.status_code == 200 else 'FAIL'})")

                # Check if Admin/TMC can see the active emergency & live ambulance
                r_live = await client.get("/api/admin/live-ambulances", headers={"Authorization": f"Bearer {admin_token}"})
                live_ambulances = r_live.json() if r_live.status_code == 200 else []
                print(f"  Admin/TMC live ambulances view: Status {r_live.status_code}, Active count: {len(live_ambulances)}")

                # Test end trip
                end_payload = {"tripId": str(trip_id)}
                r_end = await client.post("/api/trip/end", json=end_payload, headers=headers)
                print(f"  Driver POST /api/trip/end: Status {r_end.status_code} ({'PASS' if r_end.status_code == 200 else 'FAIL'})")

        print("\n" + "="*60)
        print("ALL ACTORS & FEATURES DIAGNOSTIC COMPLETED")
        print("="*60)

if __name__ == "__main__":
    asyncio.run(run_diagnostics())
