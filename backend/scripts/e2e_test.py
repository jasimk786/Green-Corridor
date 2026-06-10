"""End-to-end smoke test: signup -> approve -> login
Run:
  python scripts/e2e_test.py
Requires backend running at http://localhost:8000
"""
import os
import requests
import uuid

BASE = os.getenv("BASE_API", "http://localhost:8002/api")

# Generate unique test driver
unique = uuid.uuid4().hex[:8]
email = f"testdriver+{unique}@example.com"
password = "p1"

driver_payload = {
    "name": "Test Driver",
    "email": email,
    "phone": "9998887777",
    "licenseId": f"DL-{unique}",
    "ambulanceNumber": f"AMB-{unique}",
    "password": password,
}

print("Base API:", BASE)
print("Signing up driver:", email)
resp = requests.post(f"{BASE}/auth/signup-driver", json=driver_payload)
print("Signup status:", resp.status_code, resp.text)
resp.raise_for_status()

# Fetch pending drivers
resp = requests.get(f"{BASE}/admin/pending-drivers")
print("Pending drivers status:", resp.status_code)
resp.raise_for_status()
drivers = resp.json()

found = None
for d in drivers:
    if d.get("email") == email:
        found = d
        break

assert found, "Signed-up driver not found in pending list"
print("Found pending driver id:", found.get("id"))

# Approve the driver
approve_resp = requests.post(f"{BASE}/admin/approve-driver", json={"driverId": found.get("id")})
print("Approve status:", approve_resp.status_code, approve_resp.text)
approve_resp.raise_for_status()

# Try logging in as the driver
login_resp = requests.post(f"{BASE}/auth/login", json={"email": email, "password": password})
print("Login status:", login_resp.status_code, login_resp.text)
login_resp.raise_for_status()
login_data = login_resp.json()

assert login_data.get("token"), "No token returned"
assert login_data.get("user"), "No user returned"

print("E2E Test successful. Driver token length:", len(login_data.get("token")))
print("Driver user id:", login_data["user"].get("id"))
