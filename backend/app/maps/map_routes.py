from fastapi import APIRouter

router = APIRouter(prefix="/api/map")

@router.get("/nearby-hospitals")
async def nearby_hospitals(latitude: float, longitude: float):
    # TODO: Integrate with Google Places API
    # Return empty array (frontend expects Hospital[])
    return []

@router.get("/route")
async def route(originLat: float, originLng: float, destLat: float, destLng: float):
    # TODO: Integrate with Google Directions API
    return {"polyline": "", "distance": "0 km", "duration": "0 mins", "steps": []}
