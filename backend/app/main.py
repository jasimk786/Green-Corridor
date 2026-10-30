from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from app.auth.auth_routes import router as auth_router
from app.junction_routes import router as junction_router
from app.users.user_routes import router as admin_router
from app.trips.trip_routes import router as trip_router
from app.maps.map_routes import router as map_router
from app.onboarding.onboarding_routes import router as onboarding_router
from app.operations_routes import router as operations_router
from app.mo_routes import router as mo_router
from app.middleware.auth_middleware import JWTAuthMiddleware
from app.database.mongodb import db
import os
import logging

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

app = FastAPI(
    title="Green Corridor Backend",
    description="Smart Traffic Management System for Emergency Vehicles.",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc"
)

origins = [
    "http://localhost:3000",
    "http://localhost:5173",
    "http://localhost:5174",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5174",
]

frontend_url = os.getenv("FRONTEND_URL", "")
if frontend_url:
    origins.append(frontend_url)

extra_origins = os.getenv("ADDITIONAL_CORS_ORIGINS", "")
if extra_origins:
    origins.extend([o.strip() for o in extra_origins.split(",") if o.strip()])

origins = list(dict.fromkeys(origins))

app.add_middleware(JWTAuthMiddleware)

# CORS must be added AFTER JWTAuthMiddleware so it becomes the outermost layer in FastAPI
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"https?://([a-zA-Z0-9-]+\.)?(ngrok-free\.app|ngrok\.io)$",
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["*"],
    expose_headers=["*"],
    max_age=600,
)


app.include_router(auth_router)
app.include_router(junction_router)
app.include_router(admin_router)
app.include_router(trip_router)
app.include_router(map_router)
app.include_router(onboarding_router)
app.include_router(operations_router)
app.include_router(mo_router)
from app.route_routes import router as route_router
app.include_router(route_router)
from app.notification_routes import router as notification_router
app.include_router(notification_router)
from app.problem_statement_routes import router as problem_statement_router
app.include_router(problem_statement_router)


@app.on_event("startup")
async def startup_event():
    logger.info("Starting Green Corridor Backend...")
    await db.users.create_index("email", unique=True)
    for coll in [db.admins, db.tmc_users, db.medical_officers, db.drivers]:
        await coll.create_index("email", unique=True, sparse=True)
        await coll.create_index("username", unique=True, sparse=True)
    
    await db.drivers.create_index("driverId", unique=True, sparse=True)
    
    await db.trips.create_index([("status", 1), ("startedAt", -1)])
    await db.trip_locations.create_index([("tripId", 1), ("timestamp", -1)])
    await db.users.create_index("username", unique=True, sparse=True)
    await db.users.create_index("driverId", unique=True, sparse=True)
    try:
        await db.hospitals.create_index("registrationNumber", unique=True, sparse=True)
    except Exception:
        # Index exists with different options (e.g. non-sparse); drop and recreate
        await db.hospitals.drop_index("registrationNumber_1")
        await db.hospitals.create_index("registrationNumber", unique=True, sparse=True)
    logger.info("Green Corridor Backend started successfully!")


@app.get("/", tags=["Health"])
async def root():
    return {"status": "Backend running", "service": "Green Corridor", "version": "1.0.0"}


@app.get("/health", tags=["Health"])
async def health_check():
    return {"status": "healthy", "database": "connected", "service": "Green Corridor"}


@app.get("/api/admin/devices", tags=["Admin"])
async def get_devices(request: Request):
    from app.users.user_routes import _require_admin
    _require_admin(request)
    """Return registered hardware devices."""
    try:
        docs = await db.devices.find().to_list(length=100)
        from app.utils.serializers import doc_to_dict
        return [doc_to_dict(d) for d in docs]
    except Exception:
        return []
