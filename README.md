# PulseCorridorex (Green Corridor) — Smart Emergency Traffic Management System

**PulseCorridorex** is an intelligent emergency transit and traffic signal preemption platform connecting **Ambulances**, **Hospital Medical Officers**, **Traffic Management Centers (TMC)**, and **System Administrators** in real time.

---

## Project Structure

```text
green-corridor/
├── backend/          # FastAPI + MongoDB (Motor) REST & SSE real-time backend
├── frontend/         # React + TypeScript + Vite + Tailwind CSS web portal
├── hardware/         # ESP32 + LoRa + GPS traffic master controller firmware
├── docs/             # Operational & disaster recovery documentation
└── README.md         # Local setup & usage guide
```

---

## Prerequisites

Make sure the following are installed on your machine:

- **Python** `3.11+`
- **Node.js** `18+` or `20+` and **npm**
- **MongoDB** (either [MongoDB Community Server](https://www.mongodb.com/try/download/community) running locally on `mongodb://localhost:27017`, or a **MongoDB Atlas** connection string)

---

## 1. Backend Setup (FastAPI + MongoDB)

Open a terminal in the project root (`green-corridor/`):

```bash
cd backend

# 1. Create and activate a virtual environment
python -m venv .venv
# Windows (PowerShell):
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

# 2. Install Python dependencies
pip install -r requirements.txt

# 3. Create your local environment file
# Windows:
copy .env.example .env
# macOS / Linux:
# cp .env.example .env
```

Edit `backend/.env` and set at minimum:

```env
MONGODB_URL=mongodb://localhost:27017
DATABASE_NAME=green_corridor
JWT_SECRET=change-this-to-a-random-local-secret
FRONTEND_URL=http://localhost:5173
```

### Seed Demo Accounts (Recommended for First Run)

To populate ready-to-use test accounts for all roles (Admin, TMC, Medical Officer, Driver) and sample hospital/fleet data:

```bash
python seed_dummy_credentials.py
```

### Start the Backend Server

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

- Backend API: `http://localhost:8000`
- Interactive API Docs (dev mode): `http://localhost:8000/docs`

---

## 2. Frontend Setup (React + Vite)

Open a **second terminal** in the project root (`green-corridor/`):

```bash
cd frontend

# 1. Install npm packages
npm install

# 2. Create your local environment file
# Windows:
copy .env.example .env
# macOS / Linux:
# cp .env.example .env
```

Ensure `frontend/.env` points to your local backend:

```env
VITE_API_BASE_URL=http://localhost:8000/api
```

### Start the Frontend Dev Server

```bash
npm run dev
```

- Frontend App: `http://localhost:5173`

---

## 3. Test Credentials

After running `python seed_dummy_credentials.py` in `backend/`, you can sign in at `http://localhost:5173/login` using the **Fill Test Credentials** button on each role tab, or enter these manually (common password: **`Test@1234`**):

| Role | Tab | Username / ID | Password |
| :--- | :--- | :--- | :--- |
| **Admin** | `Admin` | `admin` | `Test@1234` |
| **TMC Operator** | `TMC` | `tmc_operator` (Role: Operator) | `Test@1234` |
| **TMC Supervisor** | `TMC` | `tmc_supervisor` (Role: Supervisor) | `Test@1234` |
| **Medical Officer** | `Medical` | `medical_officer` | `Test@1234` |
| **Ambulance Driver** | `Driver` | Driver ID: `DRV-001` / Ambulance ID: `AMB-001` | `Test@1234` |

---

## 4. Running Tests & Production Build

### Backend Tests
```bash
cd backend
pytest
```

### Frontend Typecheck, Unit Tests & Build
```bash
cd frontend
npx tsc --noEmit
npm test
npm run build
```

---

## 5. Sharing This Project Safely

If you are sharing the `green-corridor` folder directly (e.g., via ZIP or USB) instead of GitHub, **remove these local-only / sensitive items before sharing**:

- `backend/.env` and `frontend/.env` *(contain your personal database URIs, JWT secrets, and API keys; recipients should copy `.env.example` instead)*
- `backend/backups/` and `backend/data_backup_pre_cleanup/` *(local database snapshots)*
- `frontend/node_modules/`, `backend/.venv/`, `.venv/` *(large OS-specific dependency folders; recipients will run `npm install` and `pip install -r requirements.txt`)*
