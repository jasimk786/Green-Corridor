# Green Corridor — Monitoring, Backup, Rollback & Staging Verification Runbook

> **Note:** RTO/RPO targets, load-test results, and Search Console verification statuses below explicitly distinguish **Implemented in Code** vs. **Proposed / Pending External Verification**.

---

## 1. Health Checks & Observability (Implemented in Code)
- **Readiness Endpoint:** `GET /health` ([`backend/app/main.py`](../backend/app/main.py)) executes `db.command("ping")` against MongoDB and returns HTTP `503` (`{"status": "degraded", "database": "unreachable"}`) if MongoDB is unreachable.
- **Latency & Security Middleware:** `security_headers_and_observability_middleware` adds `X-Process-Time-Ms` plus `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy`, and logs warnings (`method`, `path`, `status`, `duration_ms`) for `5xx` responses or latency `> 2000ms` without logging credentials/tokens.
- **Database Pool & Indexes:** [`backend/app/database/mongodb.py`](../backend/app/database/mongodb.py) configures Motor `maxPoolSize=50`, `minPoolSize=5`, `maxIdleTimeMS=45000`, `serverSelectionTimeoutMS=5000`, and `connectTimeoutMS=5000`. Startup `lifespan` initializes compound indexes on `trips`, `trip_locations`, `signal_events`, `incidents`, `road_incidents`, `hardware_commands`, and `audit_logs`.

---

## 2. Proposed Disaster Recovery Targets (Requires Verification Drill)
- **Proposed RTO (Recovery Time Objective):** `<= 15 minutes` (Render service redeploy + DNS/Vercel instant rollback). *Status: Proposed — not yet measured via live outage drill.*
- **Proposed RPO (Recovery Point Objective):** `<= 24 hours` on automated daily MongoDB Atlas snapshots (or `<= 1 hour` if continuous oplog/PITR backup is enabled on Atlas M10+). *Status: Proposed — depends on external MongoDB Atlas tier.*

---

## 3. Rollback Procedures
### Git / Source Rollback
1. Identify last verified commit (`ced6786` prior to `e786ab7` on `fix/my-change`).
2. Revert cleanly without rewriting history on protected branches:
   ```bash
   git revert <commit-sha>
   git push origin <branch>
   ```
### Vercel Frontend Rollback
- Open **Vercel Dashboard → green-corridor-dip → Deployments**, select the previous Verified Production Deployment, and click **Promote to Production**.
### Render Backend Rollback
- Open **Render Dashboard → Service → Events/Deploys**, select the last healthy deploy, and click **Rollback to this deploy**.

---

## 4. MongoDB Backup & Restore Drill Checklist (External Owner Action)
1. Confirm MongoDB Atlas automated snapshot schedule and IP allowlist (Render egress IPs / private peering).
2. Take a pre-migration manual backup or `mongodump --uri="$MONGO_URL" --archive=backup.gz --gzip`.
3. Test restore into an isolated **staging** database (`mongorestore --nsFrom="green_corridor.*" --nsTo="green_corridor_restore_test.*"`), never onto live production data.

---

## 5. 10,000 Concurrent-User Load Testing Guide (Not Yet Executed)
- Run **only against an isolated staging Render/MongoDB environment**, never production or public free-tier OSRM/TomTom quotas:
  - Progressive virtual users: `100` → `500` → `1,000` → `2,500` → `5,000` → `10,000` using `k6` or `Locust`.
  - Measure separately: static browsing, API CRUD, MongoDB aggregations (`/api/reports/analytics`), routing (`/api/map/route`, `/api/map/nearby-hospitals`), and persistent SSE `/api/realtime/stream` connections.
  - Note single-worker in-memory `EventBroadcaster` (`asyncio.Queue`) cannot fan out SSE events across multiple Render worker processes without an external pub/sub layer, and public `router.project-osrm.org` will rate-limit high-concurrency routing unless self-hosted.

---

## 6. Public SEO & Google Search Console Checklist (Owner Action Required)
- Verify ownership of `https://green-corridor-henna.vercel.app/` in **Google Search Console** (HTML tag or DNS TXT record).
- Submit `https://green-corridor-henna.vercel.app/sitemap.xml` and inspect [`frontend/public/robots.txt`](../frontend/public/robots.txt) to verify private dashboards remain disallowed.
- Optionally add Google Analytics 4 (`gtag.js`) consent-aware measurement if public traffic analytics are needed.
- Measure real Core Web Vitals (`LCP <= 2.5s`, `INP <= 200ms`, `CLS <= 0.1`) on the live Vercel URL using Chrome Lighthouse / PageSpeed Insights after deployment.

