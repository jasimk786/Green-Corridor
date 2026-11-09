from fastapi import APIRouter, HTTPException, Depends, Request, status
from pydantic import BaseModel, Field
from typing import Dict, Any, List, Optional
import logging

from app.services.gemini_service import gemini_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/ai", tags=["AI Intelligence"])

class ChatRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=1000, description="User query for the AI Assistant")
    role: Optional[str] = Field("tmc", description="User role: tmc, medical_officer, admin")

class TrafficAnalysisRequest(BaseModel):
    routeLabel: str = Field(..., description="Name or label of the primary route")
    distanceKm: float = Field(..., ge=0)
    durationMin: float = Field(..., ge=0)
    congestionLevel: str = Field("MODERATE", description="Congestion category: LOW, MODERATE, HEAVY, SEVERE")
    trafficHotspots: Optional[List[Dict[str, Any]]] = Field(default_factory=list)
    alternativeRoutes: Optional[List[Dict[str, Any]]] = Field(default_factory=list)

class IncidentExplanationRequest(BaseModel):
    incident: Dict[str, Any] = Field(..., description="Deterministic incident metadata")

@router.get("/status")
async def get_ai_status():
    """
    Returns AI module readiness status.
    Never exposes API keys or secrets to the frontend.
    """
    return {
        "configured": gemini_service.has_api_key(),
        "model": "gemini-1.5-flash",
        "safety_mode": "STRICT_READ_ONLY_ADVISORY",
        "hardware_isolation": True,
    }

@router.post("/chat")
async def ai_chat(payload: ChatRequest, request: Request):
    """
    Interactive Q&A for TMC operators and Medical Officers grounded in real-time MongoDB telemetry.
    """
    try:
        sanitized_query = payload.query.strip()
        user_role = payload.role.strip().lower() if payload.role else "tmc"
        result = await gemini_service.answer_tmc_query(sanitized_query, user_role=user_role)
        return result
    except Exception as e:
        logger.error("Error processing AI chat query: %s", e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"AI service encountered an error: {str(e)}"
        )

@router.post("/traffic-summary")
async def ai_traffic_summary(payload: TrafficAnalysisRequest):
    """
    Summarizes TomTom and OSRM corridor route options without hallucinating road details.
    """
    try:
        result = await gemini_service.analyze_traffic_and_corridor(
            route_label=payload.routeLabel,
            distance_km=payload.distanceKm,
            duration_min=payload.durationMin,
            congestion_level=payload.congestionLevel,
            traffic_hotspots=payload.trafficHotspots or [],
            alternative_routes=payload.alternativeRoutes or [],
        )
        return result
    except Exception as e:
        logger.error("Error generating traffic summary: %s", e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Traffic AI analysis failed: {str(e)}"
        )

@router.post("/explain-incident")
async def ai_explain_incident(payload: IncidentExplanationRequest):
    """
    Generates human-readable incident interpretations and SOP recommendations for deviations/misuse.
    """
    try:
        result = await gemini_service.explain_monitoring_incident(payload.incident)
        return result
    except Exception as e:
        logger.error("Error explaining incident: %s", e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Incident explanation failed: {str(e)}"
        )

@router.get("/reports/{report_type}")
async def ai_generate_report(report_type: str):
    """
    Generates daily, weekly, or monthly performance reports from MongoDB records.
    """
    norm_type = report_type.lower().strip()
    if norm_type not in ("daily", "weekly", "monthly"):
        raise HTTPException(status_code=400, detail="Report type must be 'daily', 'weekly', or 'monthly'")
    try:
        result = await gemini_service.generate_performance_report(norm_type)
        return result
    except Exception as e:
        logger.error("Error generating AI report: %s", e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Report generation failed: {str(e)}"
        )

