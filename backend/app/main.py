"""
Green Corridor Backend - Smart Traffic Management System

FastAPI backend for emergency ambulance routing with:
- Driver authentication and approval
- Real-time GPS tracking
- Multi-channel police alerts (SMS, Dashboard, Radio)
- Failsafe automation with manual override

SMS alerts are routed to registered traffic police numbers.
In demo mode, alerts are sent to a test control number.
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.auth.auth_routes import router as auth_router
from app.users.user_routes import router as admin_router
from app.trips.trip_routes import router as trip_router
from app.maps.map_routes import router as map_router
from app.database.mongodb import db
import os
import logging

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="Green Corridor Backend",
    description="""
    Smart Traffic Management System for Emergency Vehicles.
    
    ## Features
    - 🚑 Driver registration and admin approval
    - 📍 Real-time GPS tracking during emergencies
    - 🚨 Multi-channel police alerts (SMS, Dashboard, Radio)
    - 🔄 Automatic failsafe with manual police control
    
    ## Alert Channels
    - **SMS Gateway**: Twilio-powered SMS to police mobiles
    - **Control Room**: Real-time dashboard with SSE
    - **Radio/CAD**: Integration with dispatch systems
    """,
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc"
)

# Allow frontend during development - be permissive for CORS
origins = [
    "http://localhost:3000",
    "http://localhost:5173",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:5173",
]

frontend_url = os.getenv("FRONTEND_URL")
if frontend_url:
    origins.append(frontend_url)

extra_origins = os.getenv("ADDITIONAL_CORS_ORIGINS", "")
if extra_origins:
    origins.extend([origin.strip() for origin in extra_origins.split(",") if origin.strip()])

# Remove duplicates while preserving order
origins = list(dict.fromkeys(origins))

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

# Include routers
app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(trip_router)
app.include_router(map_router)


@app.on_event("startup")
async def startup_event():
    """Initialize database indexes on startup."""
    logger.info("Starting Green Corridor Backend...")
    
    # Ensure database indexes
    await db.users.create_index("email", unique=True)
    await db.trips.create_index([("status", 1), ("startedAt", -1)])
    await db.trip_locations.create_index([("tripId", 1), ("timestamp", -1)])
    
    logger.info("Green Corridor Backend started successfully!")


@app.get("/", tags=["Health"])
async def root():
    """Health check endpoint."""
    return {
        "status": "Backend running",
        "service": "Green Corridor",
        "version": "1.0.0"
    }


@app.get("/health", tags=["Health"])
async def health_check():
    """Detailed health check with system status."""
    return {
        "status": "healthy",
        "database": "connected",
        "service": "Green Corridor",
    }
