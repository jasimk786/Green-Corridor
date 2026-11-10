from fastapi import APIRouter, Request
from app.realtime.event_broadcaster import realtime_stream

router = APIRouter()


@router.get("/api/notification/stream", tags=["Notification"])
async def notification_stream(request: Request):
    """Legacy SSE endpoint bridged to the real-time EventBroadcaster."""
    return await realtime_stream(request)
