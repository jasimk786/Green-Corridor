from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
import asyncio
import json

router = APIRouter()

async def event_generator(request: Request):
    """Yield dummy notifications as Server-Sent Events (SSE).
    The loop runs until the client disconnects.
    """
    while True:
        if await request.is_disconnected():
            break
        data = {
            "type": "info",
            "title": "Test Notification",
            "message": "This is a test notification from backend.",
            "severity": "low",
        }
        yield f"data: {json.dumps(data)}\n\n"
        await asyncio.sleep(10)

@router.get("/api/notification/stream", tags=["Notification"])
async def notification_stream(request: Request):
    """SSE endpoint for client-side notificationService.
    Currently unauthenticated for simplicity. Add auth checks if needed.
    """
    return StreamingResponse(event_generator(request), media_type="text/event-stream")
