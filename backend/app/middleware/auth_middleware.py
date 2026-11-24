from fastapi import Request, status
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from app.utils.security import decode_jwt_token
import logging

logger = logging.getLogger(__name__)

PUBLIC_ROUTES = [
    "/docs",
    "/redoc",
    "/openapi.json",
    "/health",
    "/",
    "/api/auth/signup-driver",
    "/api/auth/login",
    "/api/auth/logout",
    "/api/auth/me",
    "/auth/signup-driver",
    "/auth/login",
    "/auth/logout",
    "/auth/me",
    "/api/hospitals/register",
    "/api/map/nearby-hospitals",
    "/api/map/dynamic-hospitals",
    "/api/map/traffic/status",
    "/api/map/traffic/flow-tile",
    "/api/map/traffic/incidents",
    "/api/map/traffic",
    "/api/map/route",
    "/api/map/my-location",
    "/api/maps/nearby-hospitals",
    "/api/maps/route",
    "/api/notification/stream",
    "/api/realtime/stream",
    "/api/problem-statements",
    "/api/emergency/ambulance/update",
    "/api/junctions/telemetry",
    "/api/hardware/telemetry",
    "/api/trip/hardware-button",
    "/api/trip/emergency-command",
    "/api/ai/status",
    "/api/junctions/coordination/active-conflicts",
    "/api/auth/ambulance/device-status",
    "/api/auth/ambulance/enroll-device",
    "/api/auth/ambulance/pair-device",
    "/api/auth/ambulance/generate-pairing-code",
    "/api/auth/ambulance/driver-login",
    "/api/auth/ambulance/verify-pin",
    "/api/auth/ambulance/setup-pin",
    "/api/auth/ambulance/reset-pin",
    "/api/auth/ambulance/pin-status",
    "/api/auth/ambulance/unpair-device",
    "/api/auth/driver/forgot-password",
    "/api/auth/driver/verify-reset-token",
    "/api/auth/driver/reset-password",
    "/auth/ambulance/device-status",
    "/auth/ambulance/enroll-device",
    "/auth/ambulance/pair-device",
    "/auth/ambulance/generate-pairing-code",
    "/auth/ambulance/driver-login",
    "/auth/ambulance/verify-pin",
    "/auth/ambulance/setup-pin",
    "/auth/ambulance/reset-pin",
    "/auth/ambulance/pin-status",
    "/auth/ambulance/unpair-device",
    "/auth/driver/forgot-password",
    "/auth/driver/verify-reset-token",
    "/auth/driver/reset-password",
]


class JWTAuthMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        # Always allow OPTIONS (CORS preflight)
        if request.method == "OPTIONS":
            return await call_next(request)

        path = request.url.path

        # Extract token if provided
        token = None
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header[7:]
        elif "token" in request.cookies:
            token = request.cookies["token"]
        elif "token" in request.query_params:
            token = request.query_params["token"]

        if token:
            payload = decode_jwt_token(token)
            if payload:
                request.state.user_id = payload.get("user_id") or payload.get("id") or payload.get("sub")
                request.state.role = payload.get("role", "driver")
                request.state.hospital_id = payload.get("hospital_id")

        # Allow public routes, ambulance cockpit auth, or GET requests on junctions for map visualization
        is_public = any(path == route or (route != "/" and path.startswith(f"{route}/")) for route in PUBLIC_ROUTES)
        if is_public or path.startswith("/api/auth/ambulance") or path.startswith("/auth/ambulance") or (request.method in ("GET", "HEAD") and path.startswith("/api/junctions")):
            return await call_next(request)

        # For non-public routes, require valid auth
        if not getattr(request.state, "user_id", None):
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"detail": "Authorization token required"},
            )

        return await call_next(request)
