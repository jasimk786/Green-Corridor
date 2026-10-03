# Green Corridor — Route-Aware Junction & Signal Configuration Implementation Prompt

## Objective

Extend the existing Green Corridor Smart Ambulance Management System without rebuilding it from scratch or breaking existing functionality.

The new software flow must be:

**Driver selects hospital → OSRM calculates route → identify upcoming configured Green Corridor junctions → determine ambulance approach → verify using live GPS + heading → identify target signal → LoRa priority message → signal priority → ambulance clears junction → next junction becomes active → hospital reached.**

The project already uses:

- React + TypeScript frontend
- FastAPI backend
- MongoDB
- OpenStreetMap
- OSRM routing
- Ambulance GPS
- ESP32
- LoRa
- Driver dashboard
- Admin dashboard
- TMC dashboard
- Medical Officer/Hospital dashboard

Reuse the existing architecture and components wherever possible.

---

## 1. Driver Dashboard

When Emergency Mode is activated:

1. Display the ambulance's live GPS position.
2. Display nearby/nearest hospitals.
3. Allow the driver to select one hospital as the emergency destination.
4. Display hospital name, location, distance, ETA and route.
5. Calculate the route using the existing OSRM integration.
6. Display the complete route on the map.
7. Display the upcoming configured Green Corridor junction.
8. Display:
   - Junction name
   - Junction ID
   - Distance from ambulance
   - Expected approach direction
   - Signal status
9. Show upcoming junctions sequentially.

Example:

```text
Ambulance → Junction 1 → Junction 2 → Junction 3 → Hospital
```

The system must process the junctions in sequence.

---

## 2. Admin + TMC Junction Configuration

Add a **Junction Management / Signal Configuration** feature.

Admin and authorized TMC users must be able to manually configure each Green Corridor junction.

Do **not** require mapping every traffic signal in the city.

Only Green Corridor participating junctions should be configured.

For every junction, allow manual entry of four real-world approach coordinates:

### NORTH

- Latitude
- Longitude
- Signal ID

### EAST

- Latitude
- Longitude
- Signal ID

### SOUTH

- Latitude
- Longitude
- Signal ID

### WEST

- Latitude
- Longitude
- Signal ID

Also store:

- Junction ID
- Junction name
- Activation radius
- Active/inactive status

Example:

```text
Junction:
JUNC-001

North:
SIG-N-001
Latitude: ...
Longitude: ...

East:
SIG-E-001
Latitude: ...
Longitude: ...

South:
SIG-S-001
Latitude: ...
Longitude: ...

West:
SIG-W-001
Latitude: ...
Longitude: ...
```

The coordinates will be physically verified by the project team at the real traffic signals.

The software must support exact manual latitude/longitude entry.

Also allow the administrator/TMC to click on the map to select a location and automatically populate latitude/longitude, while still allowing manual editing.

---

## 3. MongoDB

Create or update the MongoDB junction schema.

Use a structure similar to:

```json
{
  "junction_id": "JUNC-001",
  "name": "Main Junction",
  "approaches": {
    "north": {
      "signal_id": "SIG-N-001",
      "latitude": 12.345678,
      "longitude": 76.543210
    },
    "east": {
      "signal_id": "SIG-E-001",
      "latitude": 12.345700,
      "longitude": 76.543250
    },
    "south": {
      "signal_id": "SIG-S-001",
      "latitude": 12.345620,
      "longitude": 76.543210
    },
    "west": {
      "signal_id": "SIG-W-001",
      "latitude": 12.345678,
      "longitude": 76.543150
    }
  },
  "activation_radius_m": 500,
  "active": true
}
```

Adapt this to the project's existing MongoDB conventions instead of blindly copying it.

---

## 4. Hospital Data

Ensure hospitals contain:

- hospital_id
- name
- latitude
- longitude
- emergency availability/status

The driver must be able to select a hospital using this data.

---

## 5. Route-Aware Junction Detection

This is the most important new feature.

Do **not** simply activate whichever traffic signal happens to be closest to the ambulance.

Instead:

```text
Driver selects hospital
        ↓
OSRM calculates route
        ↓
Find Green Corridor junctions located along/near route
        ↓
Sort them according to ambulance travel direction
        ↓
Identify NEXT junction
        ↓
Determine approach
        ↓
Verify using live GPS + heading
        ↓
Activate only required approach
        ↓
Ambulance crosses junction
        ↓
Mark junction completed
        ↓
Activate next junction when appropriate
```

The selected hospital defines the destination and the route determines the sequence of Green Corridor junctions.

---

## 6. Approach Direction Detection

Do **not** determine direction using latitude/longitude alone.

Use:

- Ambulance current latitude
- Ambulance current longitude
- Ambulance heading/bearing
- Ambulance speed where available
- Configured North/East/South/West approach coordinates
- Route geometry
- Distance to junction/approach

Example:

```text
OSRM route predicts:

Next junction = JUNC-001
Expected approach = SOUTH
```

Then live GPS + heading confirms that the ambulance is travelling toward the junction from SOUTH.

Result:

```text
Target junction = JUNC-001
Target approach = SOUTH
Target signal = SIG-S-001
```

Only then generate the emergency-priority message.

Use a suitable geospatial distance/bearing calculation such as Haversine distance and bearing, but integrate it with the existing project's architecture.

---

## 7. Emergency Corridor State Machine

Implement a proper state machine instead of relying only on:

```text
if distance < 500:
    activate signal
```

Suggested states:

```text
PLANNED
    ↓
APPROACHING_JUNCTION
    ↓
APPROACH_CONFIRMED
    ↓
SIGNAL_PRIORITY_REQUESTED
    ↓
SIGNAL_ACTIVE
    ↓
AMBULANCE_CROSSING
    ↓
JUNCTION_CLEARED
    ↓
NEXT_JUNCTION
    ↓
...
    ↓
HOSPITAL_REACHED
    ↓
COMPLETED
```

Store the current corridor state in the backend so Driver, TMC and MO dashboards can see the same state.

---

## 8. LoRa Message

Update emergency-priority communication so the message identifies the target junction and approach.

Do not depend only on:

```text
EMG
```

Use a structured message concept such as:

```text
EMG|AMB-001|JUNC-001|SOUTH|LAT|LON
```

Where:

- `AMB-001` = ambulance ID
- `JUNC-001` = target junction
- `SOUTH` = target approach
- `LAT/LON` = current ambulance position

Adapt the actual packet format to the existing ESP32/LoRa firmware.

The signal controller must validate that the message belongs to the expected junction and then control the corresponding signal approach.

---

## 9. Signal Control

When the ambulance approaches from SOUTH:

```text
SOUTH → GREEN
NORTH → RED
EAST  → RED
WEST  → RED
```

When approaching from NORTH:

```text
NORTH → GREEN
SOUTH → RED
EAST  → RED
WEST  → RED
```

Similarly for EAST and WEST.

Important:

Do not blindly bypass existing traffic-signal safety logic.

Preserve or implement:

- Safe phase transition
- Conflict prevention
- Timeout handling
- Communication failure handling
- Restoration logic

Do not use a simple fixed 10-second timer as the only proof that the ambulance has crossed the junction.

Use GPS/proximity/clearance logic to determine when the ambulance has cleared the junction.

---

## 10. TMC Dashboard

Improve the TMC dashboard.

Show:

- All active ambulances
- Live ambulance position
- Destination hospital
- Route
- Current junction
- Next junction
- Upcoming junctions
- Expected approach
- Current signal status
- Green Corridor status
- Distance to next junction
- Emergency status
- Junction completion status
- Alerts
- Event history

Example:

```text
ACTIVE GREEN CORRIDOR

Ambulance: AMB-001
Destination: ABC Hospital

Current:
JUNC-001
Approach: SOUTH
Distance: 320 m
Status: APPROACHING

Corridor:
✓ JUNC-001
→ JUNC-002
○ JUNC-003

ETA: 08 min
```

---

## 11. Medical Officer Dashboard

The MO/Hospital dashboard should show:

- Associated ambulance
- Live ambulance movement
- Current GPS position
- Destination hospital
- Route
- ETA
- Green Corridor status
- Current junction
- Next junction
- Emergency status

The MO must **not** have permission to modify junction coordinates.

---

## 12. Permissions

| Feature | Admin | TMC | MO | Driver |
|---|---|---|---|---|
| View ambulance | Yes | Yes | Yes | Own |
| View route | Yes | Yes | Yes | Yes |
| Nearest hospitals | Yes | Yes | Yes | Yes |
| Select hospital | No | No | No | Yes |
| Add junction | Yes | Yes | No | No |
| Edit lat/lon | Yes | Yes | No | No |
| Configure radius | Yes | Yes | No | No |
| Monitor signals | Yes | Yes | View | View |
| Activate emergency | No | No | No | Yes |
| View corridor | Yes | Yes | Yes | Yes |

Adapt this to the existing authorization system.

---

## 13. FastAPI APIs

Add or update APIs according to the existing architecture.

Required functionality:

```text
POST   /junctions
GET    /junctions
GET    /junctions/{id}
PUT    /junctions/{id}
DELETE /junctions/{id}

POST   /routes/calculate

POST   /emergency/start
GET    /emergency/{id}
GET    /emergency/{id}/corridor
GET    /emergency/{id}/next-junction

POST   /ambulances/{id}/location

POST   /junctions/{id}/priority
POST   /junctions/{id}/clear
```

Do not blindly create duplicate APIs. Reuse or modify existing endpoints if equivalent functionality already exists.

---

## 14. Frontend Components

Create or modify components according to the existing project structure.

Required UI components:

- HospitalSelector
- AmbulanceMarker
- HospitalMarker
- JunctionMarker
- SignalApproachMarker
- RoutePolyline
- NextJunctionCard
- CorridorStatus
- JunctionStatus
- JunctionMapEditor
- SignalCoordinateForm

Do not duplicate components that already exist.

---

## 15. Map Behavior

On the map display:

- Ambulance = 🚑
- Hospital = 🏥
- Junction = 🚦
- Configured approaches = NORTH / EAST / SOUTH / WEST

The active approach must have a clearly distinguishable visual state.

Example:

```text
🚑 → 🚦 SOUTH APPROACH → GREEN
```

Upcoming junctions should be visually distinguishable from the currently active junction.

---

## 16. Important Safety / Logic Rule

The system must **not activate a signal merely because the ambulance is geographically close**.

Required confirmation:

1. Junction belongs to the ambulance's selected route.
2. Junction is the next relevant Green Corridor junction.
3. Ambulance is within the configured activation radius.
4. Ambulance heading is consistent with expected approach.
5. Target approach is identified.
6. Emergency Mode is active.
7. Priority request is valid.
8. Signal controller confirms the target junction.
9. Only then execute signal priority.

If these conditions are not satisfied, do not activate the signal.

---

## 17. Backward Compatibility

Before changing anything:

1. Inspect the complete existing project.
2. Identify:
   - Frontend routes
   - Backend routes
   - MongoDB schemas
   - Authentication
   - Map components
   - OSRM integration
   - GPS handling
   - WebSocket/live tracking if present
   - LoRa integration
   - ESP32 communication
   - Driver dashboard
   - Admin dashboard
   - TMC dashboard
   - MO dashboard
3. Reuse existing components and services.
4. Do not remove existing working features.
5. Do not introduce duplicate implementations.
6. Keep existing authentication and authorization.
7. Preserve current API contracts wherever possible.
8. Make changes modular and maintainable.

---

## 18. Testing

After implementation, test these scenarios:

### Test 1 — Multi-Junction Route

Ambulance → Hospital route contains 3 configured junctions.

Verify they are ordered correctly.

### Test 2 — South Approach

Ambulance approaches J1 from SOUTH.

Verify SOUTH approach is selected.

### Test 3 — North Approach

Ambulance approaches J1 from NORTH.

Verify NORTH approach is selected.

### Test 4 — Moving Away

Ambulance is near a junction but travelling away from it.

Verify signal is NOT activated.

### Test 5 — Junction Not on Route

Ambulance is geographically close to a junction that is NOT on the selected route.

Verify signal is NOT activated.

### Test 6 — Junction Clearance

Ambulance clears J1.

Verify:

```text
J1 = COMPLETED
J2 = NEXT
```

### Test 7 — Destination Change

Hospital destination changes.

Verify the corridor is recalculated.

### Test 8 — GPS Error

GPS becomes inaccurate.

Verify the system does not blindly activate an incorrect approach.

### Test 9 — LoRa Failure

LoRa communication fails.

Verify the dashboard shows communication failure and does not falsely report successful signal activation.

### Test 10 — Emergency Cancellation

Emergency Mode is cancelled.

Verify the active corridor is safely terminated and normal operation is restored.

---

## 19. Final Architecture

The final software flow must be:

```text
DRIVER SELECTS HOSPITAL
        ↓
ROUTE IS CALCULATED
        ↓
NEXT CONFIGURED JUNCTION IDENTIFIED
        ↓
MANUALLY VERIFIED NORTH/EAST/SOUTH/WEST
COORDINATES ARE USED
        ↓
GPS + HEADING CONFIRM APPROACH
        ↓
TARGET SIGNAL IS IDENTIFIED
        ↓
LORA SENDS PRIORITY
        ↓
TARGET APPROACH GETS PRIORITY
        ↓
AMBULANCE CROSSES
        ↓
JUNCTION IS CLEARED
        ↓
NEXT JUNCTION IS ACTIVATED
        ↓
HOSPITAL IS REACHED
```

---

## 20. Implementation Deliverable

Do not just describe the changes.

Implement them in the existing codebase.

After implementation provide:

1. Files changed
2. New files created
3. Database schema changes
4. New/modified API endpoints
5. Frontend changes
6. Route-selection algorithm
7. Approach-detection algorithm
8. LoRa packet changes
9. ESP32/traffic-controller changes required
10. Environment variables required
11. Database migration/setup instructions
12. Test results
13. Remaining issues or assumptions

Most importantly:

**DO NOT replace the existing Green Corridor system.**

Extend it so that:

**DRIVER SELECTS HOSPITAL → ROUTE → NEXT CONFIGURED JUNCTION → MANUAL SIGNAL COORDINATES → GPS + HEADING VERIFICATION → TARGET SIGNAL → LORA → SIGNAL PRIORITY → JUNCTION CLEARANCE → NEXT JUNCTION → HOSPITAL.**

Start by inspecting the existing codebase and give a concise implementation plan before making changes.
