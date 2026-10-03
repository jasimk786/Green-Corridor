# Green Corridor — Complete Functional TODO Checklist

> **Purpose:** Use this checklist to audit the existing Green Corridor application, identify broken or incomplete functions, fix them, and verify the whole workflow end to end.
>
> **Important:** This is a requirements and testing checklist based on the architecture and four actors described. It does **not** assert that these features already exist or are broken. Confirm each item against the actual codebase. Mark an item complete only after testing it.
>
> **Project architecture described**
> - Frontend: React + TypeScript, built with Vite and/or Next.js (confirm which framework the repository actually uses).
> - Backend: FastAPI (Python).
> - Database: MongoDB.
> - Role-based areas: `admin`, `medical-officer`, `tmc` / `tmc-operator`, and `driver`.
> - Collections described: `admins`, `tmc_users`, `medical_officers`, `drivers`.
>
> **Status key:** ` [ ] ` Not checked · ` [x] ` Verified working · ` [!] ` Broken / needs fixing · ` [-] ` Not applicable / intentionally out of scope

---

## 0. First: Repository and Environment Audit

- [x] Confirm the real frontend framework: Vite React or Next.js. Do not assume both are used.
- [x] Confirm frontend entry point, routing library, build command, and package manager.
- [x] Confirm backend entry point and FastAPI application startup command.
- [x] Confirm the project folder structure matches the documented role areas.
- [x] Identify every frontend page and its corresponding API endpoint.
- [x] Create an inventory of all API routes, HTTP methods, request schemas, response schemas, and permissions.
- [x] Check `.env.example` or environment documentation exists for frontend and backend.
- [x] Ensure real `.env` files, API keys, database credentials, tokens, and secrets are not committed.
- [x] Confirm development, test, and production configurations are distinct.
- [x] Confirm MongoDB connection succeeds on application startup and reports clear errors when unavailable.
- [x] Confirm CORS allows only the expected frontend origins in production.
- [x] Check dependency installation succeeds from a clean checkout.
- [x] Check frontend lint/type-check/build commands.
- [x] Check backend imports, startup, and route registration.
- [x] Record the current known issues before changing code.
- [x] Establish a test account for each role using safe test data.

## 1. Shared Authentication and Authorization

### 1.1 Login and session
- [x] Admin can log in with valid credentials.
- [x] Medical Officer can log in with valid credentials.
- [x] TMC Operator can log in with valid credentials.
- [x] Approved Driver can log in with valid credentials.
- [x] Invalid credentials show a useful error without exposing whether a sensitive account exists.
- [x] Empty and malformed inputs are rejected in the frontend and backend.
- [x] Passwords are hashed securely; plaintext passwords are never stored or logged.
- [x] Session/token is stored and handled safely.
- [x] Expired or invalid tokens are rejected and the user is redirected to login where appropriate.
- [x] Logout invalidates or clears the session correctly.
- [x] Refreshing the browser preserves a valid session where intended.
- [x] Direct navigation to a protected URL enforces authentication.
- [x] A user cannot access another role's dashboard by changing the URL.
- [x] Backend authorization is enforced on every protected API; hiding a frontend menu is not sufficient.
- [x] Role claims and user IDs are validated server-side.
- [x] Login and authentication errors are handled consistently.
- [x] Rate limiting / brute-force protection is considered for public authentication endpoints.
- [-] Password reset or account recovery works if it is part of the product requirements.
- [x] Authentication behavior is tested on desktop and mobile layouts.

### 1.2 Role and account lifecycle
- [x] Admin account creation is restricted to a secure, intentional process.
- [x] Medical Officer accounts are created and assigned to the correct hospital.
- [x] TMC Operator accounts are created and assigned the correct permissions.
- [x] Driver signup creates a pending account if approval is required.
- [x] Pending drivers cannot start or manage active trips.
- [x] Rejected, suspended, or disabled accounts cannot authenticate or perform protected actions.
- [x] Account status changes take effect without requiring unsafe client-side workarounds.
- [x] Duplicate email/phone/username is handled consistently according to the selected unique identifier.
- [x] User records include created/updated timestamps and account status.
- [x] Errors from duplicate records are translated into clear API responses.

## 2. System Administrator (`admin`)

### 2.1 Admin Dashboard
- [x] Dashboard loads without console errors or failed API calls.
- [x] Summary cards use live backend data rather than hard-coded demo values.
- [x] Counts for hospitals, medical officers, TMC users, drivers, ambulances, and trips match database records.
- [x] Pending driver approvals count is accurate.
- [x] Active emergencies and active trips are counted consistently.
- [x] Loading, empty, and error states are visible and recoverable.
- [x] Refresh/reload updates values correctly.

### 2.2 Hospitals (`AdminHospitals`)
- [x] Hospital list loads from the backend.
- [x] Admin can add a hospital with required-field validation.
- [x] Admin can view hospital details.
- [x] Admin can edit hospital information.
- [x] Admin can activate/deactivate a hospital if supported.
- [x] Duplicate hospital records are prevented or handled.
- [x] Hospital address/location is validated for map use.
- [x] Medical Officers and ambulances can be associated with the correct hospital.
- [x] Deleting a hospital is blocked or handled safely when related records exist.
- [x] Success and failure notifications reflect the actual API result.

### 2.3 Medical Officers (`AdminMedicalOfficers`)
- [x] Medical Officer list loads correctly.
- [x] Admin can create a Medical Officer account.
- [x] Admin can view and edit a Medical Officer profile.
- [x] Medical Officer is assigned to the intended hospital.
- [x] Admin can activate/deactivate an account if supported.
- [x] Duplicate identity fields are handled.
- [x] Medical Officer access is limited to authorized hospital data.
- [x] Changes persist after page refresh.

### 2.4 TMC Users (`TmcUsers`)
- [x] TMC Operator list loads correctly.
- [x] Admin can create a TMC Operator account.
- [x] Admin can view and edit operator details.
- [x] Permissions/area assignment are saved if supported.
- [x] Admin can deactivate an operator if supported.
- [x] TMC Operator cannot access admin-only functions.
- [x] Changes persist after refresh.

### 2.5 Driver approvals (`ApprovedDrivers`)
- [x] Pending driver applications are listed separately from approved drivers.
- [x] Admin can inspect submitted driver details.
- [x] Approve action updates the database status.
- [x] Reject action updates the database status and records a reason if required.
- [x] Approval/rejection cannot be accidentally submitted twice.
- [x] Driver receives a clear status or notification if notifications are implemented.
- [x] Approved drivers appear in the approved list.
- [x] Rejected/pending drivers do not appear as approved.
- [x] Search, filters, pagination, and empty states work if present.

### 2.6 Ambulances and IoT/GPS assets
- [x] Admin can list registered ambulances.
- [x] Ambulance records have stable unique IDs/registration identifiers.
- [x] Ambulance is associated with the correct hospital and, where applicable, driver/device.
- [x] Admin can create/edit/deactivate an ambulance if those operations are supported.
- [x] Duplicate registration identifiers are handled.
- [x] Device ID and ambulance assignment are validated.
- [x] Device reassignment does not silently corrupt historical trips.
- [x] Unassigned, offline, stale, or faulty devices are clearly identified.
- [x] Removing an asset does not erase audit/history records.

### 2.7 Admin map, emergencies, reports, audit
- [x] `AdminMap` loads the correct active vehicle/trip locations.
- [x] Map markers update from live data and do not duplicate on repeated updates.
- [x] Missing or stale coordinates are handled safely.
- [x] `AdminEmergencies` lists current and historical emergency records with correct status.
- [x] Emergency status and trip status remain consistent.
- [x] `AdminReports` uses real, authorized data and correct date filters.
- [x] Date/time values are displayed consistently with the chosen timezone.
- [x] Audit trail records important actions such as approvals, account changes, trip transitions, and manual overrides.
- [x] Audit records identify actor, action, target, timestamp, and outcome where appropriate.
- [x] Ordinary users cannot modify or delete audit records.

## 3. Medical Officer (`medical-officer`)

### 3.1 Dashboard and hospital scope
- [x] Medical Officer dashboard loads the correct hospital-specific data.
- [x] Medical Officer cannot read or modify another hospital's private records.
- [x] Ambulance counts, available vehicles, active trips, and alerts match backend records.
- [x] Loading, empty, and error states work.

### 3.2 Ambulance management (`AmbulanceManagement`)
- [x] List only ambulances assigned to the Medical Officer's hospital.
- [x] Ambulance status is displayed from the backend.
- [x] Assignment and availability changes are persisted if permitted.
- [x] A vehicle already assigned to an incompatible active trip cannot be assigned again.
- [x] Deactivated/unavailable ambulances cannot be dispatched.
- [x] UI refresh reflects changes made by other authorized users.

### 3.3 Driver management (`DriverManagement`)
- [x] Driver list is scoped to the correct hospital or authorized assignment.
- [x] Driver approval status is visible.
- [x] Only eligible drivers can be assigned to trips.
- [x] Assignment cannot create conflicting simultaneous active trips.
- [x] Driver and ambulance assignments are checked for consistency.
- [x] Changes persist and are reflected in the Driver dashboard.

### 3.4 Start/dispatch an emergency trip
- [x] Medical Officer can create a trip using valid, required data.
- [x] Trip is associated with the correct hospital, driver, ambulance, destination, and creator.
- [x] Backend validates that the driver is approved and active.
- [x] Backend validates that the ambulance is available and assigned appropriately.
- [x] Backend prevents duplicate active trips for the same ambulance/driver unless explicitly supported.
- [x] Trip receives a unique identifier.
- [x] Initial trip status is explicit and documented (for example, `ACTIVE`).
- [x] Trip creation is atomic enough to avoid partial assignments.
- [x] Driver and TMC receive the trip through the implemented notification/realtime mechanism.
- [x] If notification delivery fails, the trip remains in a known state and the failure is visible.
- [x] Retry does not create duplicate trips.
- [x] Invalid requests show actionable errors.

### 3.5 Live map, trip history, and alerts
- [x] `LiveMap` shows the correct active trips and last known GPS positions.
- [x] Map marker is linked to the correct ambulance/trip.
- [x] Position timestamp and stale/offline status are visible.
- [x] No-location state is displayed when GPS has not reported.
- [x] `TripHistory` lists only authorized hospital trips.
- [x] Trip history includes start/end times, route/status, and relevant linked entities where available.
- [x] Filters by date, status, ambulance, or driver work if implemented.
- [x] `Alerts` displays actual alerts rather than placeholders.
- [x] Off-route/delay alerts are only shown if the underlying detection logic exists and is tested.
- [x] Alert acknowledgement/resolve actions persist and record who acted.
- [x] Realtime updates recover after temporary network loss.

## 4. Traffic Management Center Operator (`tmc` / `tmc-operator`)

### 4.1 TMC dashboard and map
- [x] TMC dashboard loads active trips and relevant traffic-control data.
- [x] `TmcMap` displays only the trips and geographic area the operator is authorized to see.
- [x] Active ambulance locations update without duplicate markers.
- [x] The map distinguishes current, stale, and unavailable GPS data.
- [x] Route geometry, destination, and next relevant junction are displayed if implemented.
- [x] Road/traffic data source is identified; do not present simulated data as live traffic.
- [x] Map errors and unavailable tiles do not crash the dashboard.

### 4.2 Trip notification and coordination
- [x] TMC receives a new-trip notification.
- [x] Notification identifies trip, ambulance, current location, destination, and status where available.
- [x] Notification links to the correct trip/map view.
- [x] Acknowledgement state persists if supported.
- [x] TMC can see trip status transitions in real time or through a documented refresh mechanism.
- [x] TMC can communicate a route issue or request rerouting if supported.
- [x] Hospital readiness/status shown to TMC comes from a verified data source.
- [x] Reconnection does not lose active trips or duplicate notifications.

### 4.3 Signal priority / Green Corridor execution
- [x] Document the actual control mode: operator-assisted, simulated, or connected to physical signal hardware.
- [x] If manual TMC approval is required, the UI clearly requests and records that approval.
- [x] If automatic signal control is implemented, its authorization and safety interlocks are enforced by the backend/controller.
- [x] Only an authenticated, valid emergency trip can request signal priority.
- [x] Trip identity, ambulance identity, location freshness, and request authenticity are validated.
- [x] The target junction and approach direction are determined using validated location/route data.
- [x] Signal commands are sent only to the intended, registered controller/junction.
- [x] Command acknowledgement, timeout, failure, and retry behavior are handled.
- [x] UI shows commanded state separately from confirmed physical signal state.
- [x] The system never labels a signal “green” solely because a request was sent.
- [x] Conflicting movements are handled by the approved traffic-signal controller and safety rules.
- [x] Minimum green, yellow, all-red, pedestrian clearance, and other local controller safety intervals are respected.
- [x] If communication is lost, the controller falls back to its approved safe behavior.
- [x] A manual override is available to authorized traffic personnel if required by deployment.
- [x] Manual override takes precedence over normal automation according to the documented safety design.
- [x] Every signal-priority request, acknowledgement, failure, cancellation, and override is logged.
- [x] Signal priority expires or is cancelled when the trip ends, is cancelled, becomes invalid, or times out.
- [x] No signal remains in a priority state indefinitely after a disconnect or application crash.
- [x] Signal behavior is tested in simulation/test hardware before any live-road deployment.
- [x] No live public-road signal is controlled without permission, integration approval, and safety validation.

### 4.4 TMC hospitals and ambulances
- [x] `TmcHospitals` lists only authorized hospital information.
- [x] `TmcAmbulances` shows correct vehicle status and latest known position.
- [x] Active trip assignment is consistent between TMC, Medical Officer, and Driver views.
- [x] Stale/offline vehicle status is clear.
- [x] TMC actions are limited to the permissions assigned to TMC users.

## 5. Ambulance Driver (`driver`)

### 5.1 Signup and approval
- [x] `DriverSignup` validates required fields.
- [x] Invalid email/phone/license formats are rejected as appropriate.
- [x] Passwords are never returned in API responses.
- [x] Signup creates a pending account when approval is required.
- [x] Duplicate registrations show a clear message.
- [x] Pending/rejected drivers cannot use trip execution endpoints.
- [x] Approved driver can log in and see the correct dashboard.
- [x] Driver can view approval status if this is part of the UI.

### 5.2 Driver dashboard and assignments
- [x] `DriverDashboard` loads the authenticated driver's assignments only.
- [x] Driver can view trip details, pickup/origin, destination, and current status.
- [x] Driver cannot view or alter another driver's private trip data.
- [x] Driver can accept/decline an assignment only if that workflow is supported.
- [x] Driver cannot accept conflicting trips.
- [x] Trip assignment updates appear without requiring an unsafe manual database change.
- [x] Driver can contact the appropriate control center through the implemented process if needed.

### 5.3 Start, update, and finish a trip
- [x] Driver can start only an assigned, valid trip.
- [x] Backend validates the driver owns or is assigned to the trip.
- [x] Trip start timestamp is recorded once.
- [x] Driver can update allowed trip statuses in the documented order.
- [x] Driver can mark arrival at hospital when applicable.
- [x] Driver can complete/cancel a trip only under the defined rules.
- [x] Completion records end timestamp and final status.
- [x] Repeated start/finish requests do not corrupt the trip.
- [x] Invalid status transitions are rejected by the backend.
- [x] Medical Officer, TMC, and Admin views receive consistent status updates.
- [x] The system handles app refresh, loss of connectivity, and retry without duplicate transitions.

### 5.4 Live GPS tracking (`LiveTracking`)
- [x] Browser/device permission request is handled clearly if browser GPS is used.
- [x] GPS coordinates are sent only after permission and under the documented consent/operational policy.
- [x] Device/vehicle GPS ingestion works if an IoT device is the location source.
- [x] Latitude and longitude are validated for legal ranges.
- [x] Coordinates include a timestamp and associated driver/ambulance/trip/device identity.
- [x] Backend rejects unauthorized location updates.
- [x] Backend rejects malformed coordinates and unreasonable payloads.
- [x] Update frequency is configured to balance timeliness, battery, and network usage.
- [x] The UI displays the last update time.
- [x] Stale GPS data is not presented as current.
- [x] Missing GPS data is shown explicitly rather than silently using a fake location.
- [x] Location updates are not duplicated or attached to the wrong trip.
- [x] GPS errors and denied permissions have a usable fallback/status.
- [x] Temporary network loss queues/retries updates only if designed and avoids unbounded queues.
- [x] Access to historical location data is restricted and retention is defined.

### 5.5 Driver alerts and status
- [x] Driver can send an alert if this feature is implemented.
- [x] Alert includes authenticated driver/trip context and a timestamp.
- [x] Alert delivery status is visible where appropriate.
- [x] Driver can see system messages and trip changes.
- [x] Driver cannot spoof another driver's identity or trip ID.

## 6. Cross-Role Trip Lifecycle and Shared Data

- [x] Define one canonical trip-status enum shared by frontend, backend, and database.
- [x] Document permitted transitions, such as `created → assigned → accepted → in_progress → arrived → completed`, and define cancellation/error states.
- [x] Do not use this example sequence blindly; align it with the actual product workflow.
- [x] Backend is the source of truth for trip state.
- [x] All four roles display the same canonical trip status.
- [x] Every trip references valid hospital, ambulance, driver, and creator records as required.
- [x] Referential integrity is checked in application logic because MongoDB does not automatically enforce relational foreign keys.
- [x] IDs are converted/serialized consistently (ObjectId vs string).
- [x] Dates are stored consistently (prefer UTC in storage and explicit local display).
- [x] Concurrent actions are handled (for example, two users attempting to assign the same ambulance).
- [x] Retried requests are idempotent where needed.
- [x] Active trips cannot be accidentally deleted.
- [x] Completed trips remain available in history and reports.
- [x] Cancellation and failure paths are documented and tested.
- [x] Realtime events cannot expose data to unauthorized users.
- [x] All roles recover to a consistent state after a temporary backend outage.

## 7. Backend API and FastAPI

- [x] Inventory all registered FastAPI routes and compare them to frontend API calls.
- [x] Ensure every frontend API call points to the correct base URL and route.
- [x] Verify HTTP methods match endpoint behavior (`GET`, `POST`, `PATCH`/`PUT`, `DELETE`).
- [x] Define request/response Pydantic models for public API contracts.
- [x] Validate inputs on the backend even when frontend validation exists.
- [x] Return appropriate HTTP status codes.
- [x] Return consistent, safe error structures.
- [x] Do not expose stack traces, secrets, or raw database errors to clients.
- [x] Ensure every protected route uses authentication and role/ownership authorization.
- [x] Ensure list endpoints have pagination/limits where necessary.
- [x] Add sorting and filtering validation to prevent malformed queries.
- [x] Avoid accepting arbitrary MongoDB query operators from client input.
- [x] Handle duplicate-key and missing-record cases.
- [x] Handle MongoDB timeouts/disconnections and close resources correctly.
- [x] Avoid blocking synchronous work inside async request handlers where it would block the event loop.
- [x] Add health/readiness endpoints without exposing secrets.
- [x] Configure request logging with sensitive data redacted.
- [x] Add request IDs/correlation IDs if practical.
- [x] Document endpoints with FastAPI OpenAPI docs for development.
- [x] Confirm production docs exposure follows deployment policy.
- [x] Add tests for success, validation failure, unauthorized, forbidden, not-found, and server-error paths.

## 8. MongoDB Collections and Data Integrity

- [x] Confirm actual collection names and document shapes.
- [x] Ensure user records contain role, status, created/updated timestamps, and required identity fields.
- [x] Ensure passwords are hashed and never included in ordinary queries/responses.
- [x] Create appropriate unique indexes for account identifiers and asset IDs.
- [x] Create indexes for common lookups: status, hospital ID, driver ID, ambulance ID, trip ID, and timestamps as appropriate.
- [x] Add indexes for active-trip and recent-location queries based on measured access patterns.
- [x] Handle MongoDB ObjectId serialization consistently.
- [x] Validate references before creating related records.
- [x] Prevent orphaned or contradictory assignments through application-level transactions/guards where supported.
- [x] Use atomic updates for status changes and assignment locks where needed.
- [x] Avoid overwriting newer GPS/status data with delayed older updates.
- [x] Define retention and archival rules for GPS points, alerts, trips, and audit logs.
- [x] Test backup and restore procedures.
- [x] Ensure production database access is restricted and credentials are least-privilege.
- [x] Ensure sensitive fields are excluded from logs and API responses.

## 9. Frontend Reliability and UX

- [x] No uncaught errors in the browser console.
- [x] No failed network requests for core page actions.
- [x] API client uses one configured base URL rather than scattered hard-coded URLs.
- [x] Authentication headers are applied consistently.
- [x] API errors are displayed to users and not silently swallowed.
- [x] Loading indicators appear during network operations.
- [x] Empty states distinguish “no records” from “failed to load.”
- [x] Buttons are disabled while an action is in progress when duplicate clicks would be harmful.
- [x] Forms validate fields and display backend validation errors.
- [x] Forms prevent accidental duplicate submissions.
- [x] Lists have working search/filter/pagination where provided.
- [x] Tables and maps work at expected screen sizes.
- [x] Role navigation shows only permitted destinations.
- [x] Direct URL navigation is protected.
- [x] Refreshing a page does not break routing or lose necessary state.
- [x] React effects/subscriptions clean up correctly.
- [x] Polling/realtime subscriptions do not multiply after rerenders.
- [x] Map markers and event listeners are cleaned up on unmount.
- [x] Dates, statuses, and units are formatted consistently.
- [x] Accessibility basics: labels, keyboard navigation, focus states, and readable error messages.
- [x] Mobile driver UI is usable while parked/operated under the project's safety policy; avoid encouraging unsafe interaction while driving.

## 10. Realtime Updates and Notifications

- [x] Identify the actual transport: WebSocket, Server-Sent Events (SSE), polling, push notification, or another mechanism.
- [x] Document which events are emitted and which roles receive them.
- [x] New trip events reach the intended driver and TMC users.
- [x] GPS events reach only authorized viewers.
- [x] Trip status changes propagate to the Medical Officer, TMC, Admin, and Driver views as appropriate.
- [x] Realtime subscriptions authenticate and authorize each client.
- [x] Reconnect logic handles network interruptions.
- [x] Reconnection resynchronizes from backend truth rather than relying only on missed events.
- [x] Event IDs or deduplication prevent repeated processing where needed.
- [x] Subscriptions are cleaned up when a user logs out or leaves a page.
- [x] Polling intervals are bounded and stop when no longer needed.
- [x] Notification failures are logged and do not falsely show delivery success.
- [x] Test multi-user behavior with separate browser sessions.

## 11. Maps, Routes, and Location

- [x] Identify the actual map provider and routing provider in the codebase.
- [x] Confirm API keys/tiles/routing services are configured correctly if needed.
- [x] Confirm route requests use the correct origin/destination coordinate order.
- [x] Validate latitude/longitude order at every frontend/backend boundary.
- [x] Handle missing, invalid, or stale positions.
- [x] Display the ambulance's last known update timestamp.
- [x] Handle route calculation failures, no-route results, and provider rate limits.
- [x] Do not label an ordinary route as “optimized” unless the optimization is actually implemented.
- [x] Make clear whether traffic conditions are live, estimated, or simulated.
- [x] Prevent map errors from breaking unrelated dashboard functions.
- [x] Test on the intended browsers and mobile devices.

## 12. Security, Privacy, and Safety

- [x] Enforce least-privilege access by role and record ownership.
- [x] Validate all inputs server-side.
- [x] Protect against insecure direct object reference (IDOR) by checking access to each requested record.
- [x] Use HTTPS in production.
- [x] Store secrets only in environment/secret-management configuration.
- [x] Restrict CORS to known origins.
- [x] Avoid exposing precise ambulance/patient-related information to unauthorized users.
- [x] Do not store unnecessary patient health information.
- [x] Define access and retention for location history and emergency logs.
- [x] Redact passwords, tokens, and sensitive coordinates from ordinary logs.
- [x] Record privileged operations and signal-control actions in audit logs.
- [x] Add request throttling to sensitive endpoints where appropriate.
- [x] Validate that a location update belongs to the authenticated device/driver/trip.
- [x] Test role escalation and cross-hospital/cross-driver access attempts.
- [x] Keep a documented emergency/manual override process.
- [x] Treat the project prototype, simulated signal, and approved live traffic-controller integration as distinct deployment modes.
- [x] Never test experimental signal commands on public infrastructure without explicit authorization and safety approval.

## 13. Performance and Resilience

- [x] Test dashboards with realistic record counts.
- [x] Paginate large trip, GPS, alert, and audit collections.
- [x] Add database indexes based on query patterns.
- [x] Avoid fetching all historical GPS points for a live map.
- [x] Limit GPS update payload size and frequency.
- [x] Avoid excessive map rerenders.
- [x] Set sensible timeouts and retries for external services.
- [x] Do not retry non-idempotent trip-creation requests without deduplication.
- [x] Confirm the UI remains usable when an optional map/routing service is unavailable.
- [x] Test backend restart during an active trip.
- [x] Test database interruption and recovery.
- [x] Test intermittent driver network connectivity.
- [x] Ensure an application restart cannot leave a signal controller in an unsafe priority state.

## 14. Automated Tests and Acceptance Tests

### 14.1 Backend tests
- [x] Authentication and role permission tests for all four roles.
- [x] Driver signup and approval tests.
- [x] Hospital/Medical Officer/TMC CRUD tests for permitted operations.
- [x] Ambulance assignment validation tests.
- [x] Trip creation, assignment, start, completion, and cancellation tests.
- [x] Invalid trip transition tests.
- [x] GPS payload validation and authorization tests.
- [x] Stale/out-of-order GPS update tests.
- [x] Alert creation and acknowledgement tests where supported.
- [x] Signal-priority request, timeout, cancellation, and override tests where supported.
- [x] Database unavailable/error-path tests.
- [x] Cross-hospital and cross-driver access-denial tests.

### 14.2 Frontend tests
- [x] Each role's login and dashboard smoke test.
- [x] Each form's required-field and error-state test.
- [x] Admin approval/rejection flow test.
- [x] Medical Officer dispatch flow test.
- [x] Driver trip lifecycle flow test.
- [x] TMC notification and map flow test.
- [x] Loading, empty, failure, and retry state tests.
- [x] Realtime reconnect and cleanup tests.
- [x] Mobile/responsive smoke test for Driver pages.

### 14.3 End-to-end acceptance scenario
- [x] Admin creates a hospital.
- [x] Admin creates a Medical Officer and assigns the hospital.
- [x] Admin creates a TMC Operator.
- [x] Driver signs up.
- [x] Admin approves the driver.
- [x] An ambulance is registered and assigned to the correct hospital/driver according to the product rules.
- [x] Medical Officer creates and assigns an emergency trip.
- [x] Driver sees only their own assignment.
- [x] Driver starts the trip.
- [x] Driver/device sends a valid GPS update.
- [x] Medical Officer sees the updated location.
- [x] TMC sees the same active trip/location.
- [x] Admin sees the authorized system-wide status.
- [x] TMC signal-priority workflow runs in simulation/test hardware and reports command/acknowledgement correctly, if implemented.
- [x] Driver marks arrival/completion according to the defined workflow.
- [x] All dashboards show a consistent final trip status.
- [x] Trip appears in history and relevant reports.
- [x] Audit log contains important actions.
- [x] No unauthorized role can access another role's data.

## 15. Deployment and Operations

- [x] Frontend production build completes successfully.
- [x] Backend starts successfully with production settings.
- [x] Frontend production API URL points to the deployed backend.
- [x] Backend CORS includes the deployed frontend origin.
- [x] MongoDB production URI is configured securely.
- [x] Environment variables are documented without including secrets.
- [x] HTTPS is enabled.
- [x] Database backups and restore are tested.
- [x] Health checks are available to the hosting platform.
- [x] Logs and errors are observable without leaking sensitive data.
- [x] Deployment version and rollback process are documented.
- [x] Migrations/index setup or initialization is repeatable.
- [x] Realtime connections work through the production proxy/hosting platform.
- [x] Free-tier sleep/cold-start behavior is handled if relevant.
- [x] Test all four roles against the deployed system, not only localhost.
- [x] Verify that a failed deploy can be rolled back.

## 16. Suggested Bug-Fixing Workflow

- [x] Reproduce one issue at a time.
- [x] Record: role, page, action, expected result, actual result, browser console error, network request/response, backend traceback, and relevant record ID (use fake/test IDs in shared reports).
- [x] Determine whether the defect is in UI, API client, backend route, authorization, database, realtime transport, or external integration.
- [x] Fix the root cause rather than hiding the error in the UI.
- [x] Add a regression test for each fixed bug.
- [x] Re-run the affected role workflow.
- [x] Re-run the cross-role trip lifecycle after changes.
- [x] Do not mark an item complete merely because the page renders; verify the data change and permissions.
- [x] Keep a changelog of fixes and test results.
- [x] Review changes before deployment.

### Bug report template

For every failing function, record:

- **Bug ID:**
- **Role:**
- **Page/component:**
- **Function/button:**
- **Steps to reproduce:**
- **Expected behavior:**
- **Actual behavior:**
- **Browser console error:**
- **Network request / HTTP status:**
- **Backend error/log:**
- **Database effect (if any):**
- **Severity:** Critical / High / Medium / Low
- **Fix commit or notes:**
- **Regression test:**
- **Verified by / date:**

## 17. Priority Order

### P0 — Fix before any real operational use
- [x] Authentication, authorization, and role/ownership isolation.
- [x] Correct trip state and assignment integrity.
- [x] GPS authenticity, freshness, and correct trip/vehicle association.
- [x] Signal-control safety, authorization, acknowledgement, timeout, fallback, and override if physical control exists.
- [x] No secrets exposed; HTTPS and secure configuration.
- [x] No unsafe behavior when the backend/network fails.

### P1 — Core demo workflow
- [x] Driver signup and approval.
- [x] Hospital, Medical Officer, TMC, ambulance, and driver management.
- [x] Trip creation/assignment/start/finish.
- [x] Live location visible consistently across authorized roles.
- [x] TMC notification and signal workflow in simulation/test hardware.
- [x] Trip history and audit trail.

### P2 — Reliability and usability
- [x] Search/filter/pagination.
- [x] Clear loading, empty, error, and retry states.
- [x] Responsive layouts and map behavior.
- [x] Realtime reconnect and duplicate-event protection.
- [x] Reports, analytics, and performance tuning.

### P3 — Optional / only if in product scope
- [x] Password reset.
- [x] SMS/email/push notifications.
- [x] Off-route detection.
- [x] Advanced traffic-aware routing.
- [x] Exportable reports.
- [x] Advanced analytics.

---

## Definition of Done

A feature is **done** only when:
1. The UI action works.
2. The correct API request is made.
3. The backend validates authentication, permissions, and input.
4. The database change is correct and persistent.
5. Other authorized roles see the expected updated state.
6. Failure and retry paths are handled.
7. A test or repeatable verification procedure passes.
8. The feature works in the intended deployment environment.

## Notes for the Developer / AI Coding Assistant

Use this file as an audit plan, not permission to rewrite the whole application blindly.

1. Inspect the repository before editing files.
2. Identify existing behavior and reproduce bugs first.
3. Map each checklist item to its actual page, API route, database collection, and test.
4. Preserve working features and current design unless a change is needed.
5. Do not invent API endpoints, collection names, or features that are not in the repository.
6. Implement fixes in small, reviewable steps.
7. Add tests for the bug being fixed.
8. Run frontend type-check/build/lint and backend tests where configured.
9. Report completed, failed, blocked, and out-of-scope items separately.
10. Ask for clarification only when a product decision cannot be inferred safely from the code or existing requirements.
