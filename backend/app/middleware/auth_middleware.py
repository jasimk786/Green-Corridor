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
    "/api/map/route",
    "/api/maps/nearby-hospitals",
    "/api/maps/route",
    "/api/notification/stream",
    "/api/realtime/stream",
    "/api/problem-statements",
    "/api/emergency/ambulance/update",
    "/api/trip/hardware-button",
    "/api/trip/emergency-command",
]



class JWTAuthMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        # Always allow OPTIONS (CORS preflight)
        if request.method == "OPTIONS":
            return await call_next(request)

        path = request.url.path

        # Allow public routes
        if any(path == route or (route != "/" and path.startswith(f"{route}/")) for route in PUBLIC_ROUTES):
            return await call_next(request)

        # Extract token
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
                request.state.user_id = payload.get("user_id")
                request.state.role = payload.get("role", "driver")
                request.state.hospital_id = payload.get("hospital_id")
                return await call_next(request)
            else:
                return JSONResponse(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    content={"detail": "Invalid or expired token"},
                )

        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": "Authorization token required"},
        )
