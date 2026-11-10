"""
Real-time Event Hub for Green Corridor.
Provides Server-Sent Events (SSE) broadcasting for live ambulance location updates,
route changes, hospital arrival detections, and junction priority triggers.
"""

import asyncio
import json
import logging
from typing import Dict, Set, Optional, Any
from datetime import datetime
from fastapi import APIRouter, Request, Query
from fastapi.responses import StreamingResponse

logger = logging.getLogger("realtime.broadcaster")

router = APIRouter(prefix="/api/realtime", tags=["Real-time Operations"])


class EventBroadcaster:
    """In-memory asynchronous event bus for broadcasting events to active SSE connections."""

    def __init__(self):
        # Maps client_id -> asyncio.Queue
        self._subscribers: Dict[str, asyncio.Queue] = {}
        # Client metadata (e.g. role, trip_id)
        self._metadata: Dict[str, Dict[str, Any]] = {}
        self._lock = asyncio.Lock()

    async def subscribe(self, client_id: str, metadata: Optional[Dict[str, Any]] = None) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(maxsize=100)
        async with self._lock:
            self._subscribers[client_id] = queue
            self._metadata[client_id] = metadata or {}
        logger.info(f"Client {client_id} subscribed to real-time events. Total clients: {len(self._subscribers)}")
        return queue

    async def unsubscribe(self, client_id: str):
        async with self._lock:
            self._subscribers.pop(client_id, None)
            self._metadata.pop(client_id, None)
        logger.info(f"Client {client_id} disconnected. Total clients: {len(self._subscribers)}")

    async def broadcast(self, event_type: str, data: Dict[str, Any], target_trip_id: Optional[str] = None):
        """Broadcast an event to all matching subscribers."""
        payload = {
            "event": event_type,
            "data": data,
            "timestamp": datetime.utcnow().isoformat()
        }
        json_data = json.dumps(payload)
        sse_message = f"event: {event_type}\ndata: {json_data}\n\n"

        async with self._lock:
            subscribers_snapshot = list(self._subscribers.items())

        for client_id, queue in subscribers_snapshot:
            # If target_trip_id specified, broadcast to relevant trip listeners, TMC, or admins
            client_meta = self._metadata.get(client_id, {})
            client_trip = client_meta.get("tripId")
            client_role = client_meta.get("role")

            should_send = True
            if target_trip_id:
                if client_role in {"admin", "tmc", "tmc-operator", "tmc-supervisor", "medical-officer"}:
                    should_send = True
                elif client_trip and client_trip != target_trip_id:
                    should_send = False

            if should_send:
                try:
                    if queue.full():
                        try:
                            queue.get_nowait()
                        except asyncio.QueueEmpty:
                            pass
                    queue.put_nowait(sse_message)
                except Exception as e:
                    logger.debug(f"Failed to queue event for {client_id}: {e}")


broadcaster = EventBroadcaster()


async def sse_event_stream(request: Request, client_id: str):
    queue = await broadcaster.subscribe(client_id, {
        "role": getattr(request.state, "role", "guest"),
        "tripId": request.query_params.get("tripId"),
    })
    try:
        # Initial heartbeat
        yield f"event: connected\ndata: {json.dumps({'status': 'connected', 'clientId': client_id})}\n\n"

        while True:
            if await request.is_disconnected():
                break

            try:
                # Wait for next event with a 15-second heartbeat timeout
                msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                yield msg
            except asyncio.TimeoutError:
                # Keep-alive heartbeat comment
                yield ": ping\n\n"
    except asyncio.CancelledError:
        pass
    finally:
        await broadcaster.unsubscribe(client_id)


@router.get("/stream")
async def realtime_stream(request: Request, tripId: Optional[str] = Query(None)):
    """SSE endpoint for real-time live ambulance tracking and corridor events."""
    user_id = getattr(request.state, "user_id", None)
    import secrets
    client_id = f"client-{user_id or 'anon'}-{secrets.token_hex(6)}"
    return StreamingResponse(
        sse_event_stream(request, client_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "Content-Encoding": "identity",
            "X-Accel-Buffering": "no",
        }
    )

