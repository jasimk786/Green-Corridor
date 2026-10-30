# Green Corridor - Dummy Testing Credentials

This document provides ready-to-use dummy credentials to test all actors across the Green Corridor platform.

> **Common Password:** `Test@1234` for all test accounts.
> 
> A **⚡ Fill Test Credentials** button is also available directly on the login screen for 1-click credential filling.

---

## 1. System Administrator (`admin`)
* **Portal Tab:** `Admin`
* **Username / Email:** `admin` *(or `admin@greencorridor.com` / `admin@example.com`)*
* **Password:** `Test@1234`
* **Redirects To:** `/admin`
* **Accessible Features:**
  - Full system oversight & analytics
  - Hospital management (`/admin/hospitals`)
  - Medical Officer accounts (`/admin/medical-officers`)
  - Ambulance fleet overview (`/admin/ambulances`)
  - Driver registry & approvals (`/admin/drivers`)
  - TMC user governance (`/admin/tmc-users`)
  - Live emergency monitoring & tracking (`/admin/monitoring`, `/admin/tracking`)
  - Trip logs & audit trail (`/admin/trips`, `/admin/audit-logs`)
  - Hardware devices & problem statements (`/admin/devices`, `/admin/problem-statements`)

---

## 2. Traffic Management Center (TMC) Operator (`tmc-operator`)
* **Portal Tab:** `TMC`
* **TMC Username:** `tmc_operator` *(or `jasim-80`)*
* **Role Dropdown:** `Operator`
* **Password:** `Test@1234`
* **Redirects To:** `/tmc`
* **Accessible Features:**
  - Real-time traffic map & active ambulance corridor routing (`/tmc/map`)
  - Signal junction status and signal controls (`/tmc/junctions`, `/tmc/signals`)
  - Active Green Corridors monitoring (`/tmc/corridors`)
  - System alerts & incident logs (`/tmc/alerts`, `/tmc/activity-log`)
  - Operational reports (`/tmc/reports`)

---

## 3. Traffic Management Center (TMC) Supervisor (`tmc-supervisor`)
* **Portal Tab:** `TMC`
* **TMC Username:** `tmc_supervisor` *(or `jasim-79`)*
* **Role Dropdown:** `Supervisor`
* **Password:** `Test@1234`
* **Redirects To:** `/tmc`
* **Accessible Features:**
  - All operator capabilities
  - Hospital verification and approval workflows (`/tmc/hospitals`)
  - Medical officer creation and credential issuance
  - Administrative escalation and clearance overrides

---

## 4. Medical Officer (`medical-officer`)
* **Portal Tab:** `Med Officer`
* **Username / Email:** `medical_officer` *(or `doctor@greencorridor.com` / `rohi-13`)*
* **Password:** `Test@1234`
* **Linked Hospital:** `Mission Hospital`
* **Redirects To:** `/medical-officer`
* **Accessible Features:**
  - Hospital emergency department details (`/medical-officer/hospital`)
  - Hospital ambulance fleet management (`/medical-officer/ambulances`)
  - Driver registration and ambulance assignment (`/medical-officer/drivers`)
  - Live dispatch map & patient transit tracking (`/medical-officer/map`)
  - Emergency alerts and incoming ambulance ETA (`/medical-officer/alerts`)
  - Hospital trip history and clinical audit logs (`/medical-officer/trips`, `/medical-officer/audit`)

---

## 5. Ambulance Driver (`driver`)
* **Portal Tab:** `Driver`
* **Driver ID:** `DRV-001` *(or username `driver` / email `driver@greencorridor.com`)*
* **Ambulance ID:** `AMB-001` *(Vehicle: `KA-09-EM-108` - ALS Force Traveller)*
* **Password:** `Test@1234`
* **Redirects To:** `/driver`
* **Accessible Features:**
  - Driver active navigation and route map (`/driver/map`)
  - Nearest emergency hospitals directory (`/driver/hospitals`)
  - 1-Touch Emergency Corridor mode & siren alert (`/driver/emergency`)
  - Active trip lifecycle: Start Trip, Route Alternatives, Traffic Signal Density, End Trip (`/driver/trip`)
  - Trip history & transit metrics (`/driver/history`)
  - TMC notifications and reroute notices (`/driver/notifications`)

---

## Quick Re-seed Script

If you ever wipe or modify the database and want to reset the dummy test credentials, run:

```bash
python backend/seed_dummy_credentials.py
```

This will automatically create/update all 5 actor accounts, the verified hospital, assigned ambulances, and run automated self-test validations.

