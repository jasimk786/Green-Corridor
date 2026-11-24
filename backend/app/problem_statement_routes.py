# -*- coding: utf-8 -*-
"""Problem Statements & Domain-based Limit Management API

Enables administrators to configure problem statements, specify domain constraints,
and set maximum acceptance limits for teams.
Enforces domain filtering and blocks selection once the configured limit is reached.
"""

from fastapi import APIRouter, Request, HTTPException, status, Query
from typing import Optional, List, Dict, Any
from datetime import datetime
from bson import ObjectId
import re
import os

from app.database.mongodb import db
from app.utils.serializers import doc_to_dict
from app.models.problem_statement import (
    ProblemStatementCreate,
    ProblemStatementUpdate,
    TeamSelectRequest,
    TeamUnselectRequest,
)

router = APIRouter(prefix="/api/problem-statements", tags=["Problem Statements"])


def _require_admin_or_dev(request: Request):
    app_env = os.getenv("APP_ENV", os.getenv("ENVIRONMENT", "development")).lower()
    if app_env == "production":
        user_id = getattr(request.state, "user_id", None)
        role = getattr(request.state, "role", None)
        if not user_id or role != "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Admin authorization required to modify seed or reset test data in production",
            )


def _normalize_statement(doc: Dict[str, Any]) -> Dict[str, Any]:
    if not doc:
        return {}
    res = doc_to_dict(doc)
    selected_teams = res.get("selected_teams") or []
    max_limit = int(res.get("max_limit", 3))
    selected_count = len(selected_teams)

    res["id"] = res.get("_id", "")
    res["selected_teams"] = selected_teams
    res["selected_count"] = selected_count
    res["max_limit"] = max_limit
    res["is_limit_reached"] = selected_count >= max_limit
    res["available_slots"] = max(0, max_limit - selected_count)
    res["domain"] = res.get("domain", "General")
    res["is_active"] = res.get("is_active", True)
    return res


def _domain_matches(team_domain: str, statement_domain: str) -> bool:
    td = (team_domain or "").strip().lower()
    sd = (statement_domain or "").strip().lower()
    if not sd or sd in ["all", "any", "open", "all domains", "open innovation", "general"]:
        return True
    if not td:
        return False
    if td == sd:
        return True
    # Substring or keyword match (e.g. "Smart Transportation" vs "Transportation")
    if td in sd or sd in td:
        return True
    return False


@router.get("", summary="List all problem statements with domain and limit stats")
async def list_problem_statements(
    domain: Optional[str] = Query(None, description="Filter by domain"),
    status: Optional[str] = Query("all", description="all | available | full"),
    search: Optional[str] = Query(None, description="Search keyword in title, code or description"),
):
    query: Dict[str, Any] = {}

    if domain and domain.lower() != "all":
        query["domain"] = {"$regex": f"^{re.escape(domain)}$", "$options": "i"}

    docs = await db.problem_statements.find(query).sort("created_at", -1).to_list(length=500)
    statements = [_normalize_statement(d) for d in docs]

    if search:
        s_lower = search.strip().lower()
        statements = [
            s for s in statements
            if s_lower in s.get("title", "").lower()
            or s_lower in s.get("code", "").lower()
            or s_lower in s.get("domain", "").lower()
            or s_lower in s.get("description", "").lower()
        ]

    if status == "available":
        statements = [s for s in statements if not s["is_limit_reached"]]
    elif status == "full":
        statements = [s for s in statements if s["is_limit_reached"]]

    return statements


@router.get("/{statement_id}", summary="Get a problem statement by ID or code")
async def get_problem_statement(statement_id: str):
    query = {"code": statement_id}
    if ObjectId.is_valid(statement_id):
        query = {"$or": [{"_id": ObjectId(statement_id)}, {"code": statement_id}]}

    doc = await db.problem_statements.find_one(query)
    if not doc:
        raise HTTPException(status_code=404, detail="Problem statement not found")
    return _normalize_statement(doc)


@router.post("", status_code=status.HTTP_201_CREATED, summary="Create a new problem statement")
async def create_problem_statement(data: ProblemStatementCreate):
    # Auto-generate code if missing
    code = data.code
    if not code:
        count = await db.problem_statements.count_documents({})
        code = f"PS-{count + 1:03d}"

    # Check for existing code
    existing = await db.problem_statements.find_one({"code": code})
    if existing:
        count = await db.problem_statements.count_documents({})
        code = f"PS-{count + 1:03d}-{datetime.utcnow().strftime('%M%S')}"

    now = datetime.utcnow().isoformat()
    doc = {
        "code": code,
        "title": data.title.strip(),
        "description": data.description.strip(),
        "domain": data.domain.strip(),
        "max_limit": data.max_limit,
        "sponsor": data.sponsor or "Green Corridor Innovation Lab",
        "difficulty": data.difficulty or "Intermediate",
        "tags": data.tags or [],
        "is_active": data.is_active if data.is_active is not None else True,
        "selected_teams": [],
        "selected_count": 0,
        "created_at": now,
        "updated_at": now,
    }

    result = await db.problem_statements.insert_one(doc)
    created = await db.problem_statements.find_one({"_id": result.inserted_id})
    return _normalize_statement(created)


@router.put("/{statement_id}", summary="Update a problem statement or adjust its limit")
async def update_problem_statement(statement_id: str, data: ProblemStatementUpdate):
    query = {"code": statement_id}
    if ObjectId.is_valid(statement_id):
        query = {"$or": [{"_id": ObjectId(statement_id)}, {"code": statement_id}]}

    existing = await db.problem_statements.find_one(query)
    if not existing:
        raise HTTPException(status_code=404, detail="Problem statement not found")

    update_fields: Dict[str, Any] = {"updated_at": datetime.utcnow().isoformat()}
    if data.title is not None:
        update_fields["title"] = data.title.strip()
    if data.description is not None:
        update_fields["description"] = data.description.strip()
    if data.domain is not None:
        update_fields["domain"] = data.domain.strip()
    if data.max_limit is not None:
        update_fields["max_limit"] = data.max_limit
    if data.sponsor is not None:
        update_fields["sponsor"] = data.sponsor.strip()
    if data.difficulty is not None:
        update_fields["difficulty"] = data.difficulty.strip()
    if data.tags is not None:
        update_fields["tags"] = data.tags
    if data.is_active is not None:
        update_fields["is_active"] = data.is_active

    await db.problem_statements.update_one({"_id": existing["_id"]}, {"$set": update_fields})
    updated = await db.problem_statements.find_one({"_id": existing["_id"]})
    return _normalize_statement(updated)


@router.delete("/{statement_id}", summary="Delete a problem statement")
async def delete_problem_statement(statement_id: str):
    query = {"code": statement_id}
    if ObjectId.is_valid(statement_id):
        query = {"$or": [{"_id": ObjectId(statement_id)}, {"code": statement_id}]}

    result = await db.problem_statements.delete_one(query)
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Problem statement not found")
    return {"status": "success", "message": f"Problem statement {statement_id} deleted"}


@router.post("/{statement_id}/select", summary="Team selects a problem statement (validates domain & limit)")
async def select_problem_statement(statement_id: str, payload: TeamSelectRequest):
    query = {"code": statement_id}
    if ObjectId.is_valid(statement_id):
        query = {"$or": [{"_id": ObjectId(statement_id)}, {"code": statement_id}]}

    doc = await db.problem_statements.find_one(query)
    if not doc:
        raise HTTPException(status_code=404, detail="Problem statement not found")

    if not doc.get("is_active", True):
        raise HTTPException(status_code=400, detail="This problem statement is currently inactive and cannot be selected.")

    # 1. Domain Validation
    statement_domain = doc.get("domain", "General")
    if not _domain_matches(payload.team_domain, statement_domain):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Domain Mismatch: Your team belongs to '{payload.team_domain}', but this problem statement "
                f"is strictly reserved for '{statement_domain}'. Only teams in the matching domain can select it."
            ),
        )

    # 2. Acceptance Limit Validation
    selected_teams = doc.get("selected_teams") or []
    max_limit = int(doc.get("max_limit", 3))

    if len(selected_teams) >= max_limit:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Acceptance Limit Reached: Maximum {max_limit} teams have already selected "
                f"'{doc.get('title')}' ({len(selected_teams)}/{max_limit} slots filled). "
                f"This problem statement is now disabled for new selections."
            ),
        )

    # 3. Duplicate Team Validation
    for t in selected_teams:
        if t.get("team_id") == payload.team_id or t.get("team_name", "").lower() == payload.team_name.lower():
            raise HTTPException(
                status_code=400,
                detail=f"Team '{payload.team_name}' has already selected this problem statement.",
            )

    # 4. Enroll Team
    new_team_record = {
        "team_id": payload.team_id,
        "team_name": payload.team_name,
        "team_domain": payload.team_domain,
        "selected_at": datetime.utcnow().isoformat(),
    }

    await db.problem_statements.update_one(
        {"_id": doc["_id"]},
        {
            "$push": {"selected_teams": new_team_record},
            "$inc": {"selected_count": 1},
            "$set": {"updated_at": datetime.utcnow().isoformat()},
        },
    )

    updated = await db.problem_statements.find_one({"_id": doc["_id"]})
    normalized = _normalize_statement(updated)
    return {
        "status": "success",
        "message": f"Team '{payload.team_name}' successfully enrolled in '{doc.get('title')}'.",
        "statement": normalized,
    }


@router.post("/{statement_id}/unselect", summary="Remove a team selection from a problem statement")
async def unselect_problem_statement(statement_id: str, payload: TeamUnselectRequest):
    query = {"code": statement_id}
    if ObjectId.is_valid(statement_id):
        query = {"$or": [{"_id": ObjectId(statement_id)}, {"code": statement_id}]}

    doc = await db.problem_statements.find_one(query)
    if not doc:
        raise HTTPException(status_code=404, detail="Problem statement not found")

    selected_teams = doc.get("selected_teams") or []
    new_teams = [t for t in selected_teams if t.get("team_id") != payload.team_id]

    if len(new_teams) == len(selected_teams):
        raise HTTPException(status_code=404, detail=f"Team with ID '{payload.team_id}' not found in this problem statement.")

    await db.problem_statements.update_one(
        {"_id": doc["_id"]},
        {
            "$set": {
                "selected_teams": new_teams,
                "selected_count": len(new_teams),
                "updated_at": datetime.utcnow().isoformat(),
            }
        },
    )

    updated = await db.problem_statements.find_one({"_id": doc["_id"]})
    return {
        "status": "success",
        "message": "Team selection removed. A slot has been released.",
        "statement": _normalize_statement(updated),
    }


@router.post("/{statement_id}/reset", summary="Admin reset all selections for a problem statement")
async def reset_problem_statement_selections(statement_id: str, request: Request):
    _require_admin_or_dev(request)
    query = {"code": statement_id}
    if ObjectId.is_valid(statement_id):
        query = {"$or": [{"_id": ObjectId(statement_id)}, {"code": statement_id}]}

    doc = await db.problem_statements.find_one(query)
    if not doc:
        raise HTTPException(status_code=404, detail="Problem statement not found")

    await db.problem_statements.update_one(
        {"_id": doc["_id"]},
        {
            "$set": {
                "selected_teams": [],
                "selected_count": 0,
                "updated_at": datetime.utcnow().isoformat(),
            }
        },
    )
    updated = await db.problem_statements.find_one({"_id": doc["_id"]})
    return {
        "status": "success",
        "message": "All selections reset successfully. Problem statement is open.",
        "statement": _normalize_statement(updated),
    }


@router.post("/seed", summary="Seed realistic problem statements with domains and limits for testing")
async def seed_problem_statements(request: Request):
    _require_admin_or_dev(request)
    demo_statements = [
        {
            "code": "PS-001",
            "title": "Smart Emergency Ambulance Corridor Routing & Dynamic Signal Clearance",
            "description": "Design an automated traffic management protocol that synchronizes upcoming traffic lights to green as an emergency vehicle approaches, minimizing transit time while avoiding gridlock.",
            "domain": "Smart Transportation & Logistics",
            "max_limit": 3,
            "sponsor": "Department of Urban Transportation",
            "difficulty": "Hard",
            "tags": ["IoT", "GPS", "Traffic Signals", "FastAPI"],
            "is_active": True,
            "selected_teams": [
                {
                    "team_id": "team-trans-01",
                    "team_name": "Velocity Grid",
                    "team_domain": "Smart Transportation & Logistics",
                    "selected_at": datetime.utcnow().isoformat(),
                },
                {
                    "team_id": "team-trans-02",
                    "team_name": "RapidResponse AI",
                    "team_domain": "Smart Transportation & Logistics",
                    "selected_at": datetime.utcnow().isoformat(),
                },
            ],
            "selected_count": 2,
            "created_at": datetime.utcnow().isoformat(),
            "updated_at": datetime.utcnow().isoformat(),
        },
        {
            "code": "PS-002",
            "title": "AI-Powered Patient Triage & Real-Time Vital Signs Telemetry",
            "description": "Develop a lightweight on-board tele-triage dashboard that connects paramedic wearable monitors to receiving emergency room doctors with predictive severity scoring.",
            "domain": "Healthcare & MedTech",
            "max_limit": 3,
            "sponsor": "National Emergency Health Council",
            "difficulty": "Medium",
            "tags": ["AI/ML", "Healthcare", "WebSockets", "Telemetry"],
            "is_active": True,
            "selected_teams": [
                {
                    "team_id": "team-health-01",
                    "team_name": "BioPulse Labs",
                    "team_domain": "Healthcare & MedTech",
                    "selected_at": datetime.utcnow().isoformat(),
                },
                {
                    "team_id": "team-health-02",
                    "team_name": "CardioShield",
                    "team_domain": "Healthcare & MedTech",
                    "selected_at": datetime.utcnow().isoformat(),
                },
                {
                    "team_id": "team-health-03",
                    "team_name": "MedGuardians",
                    "team_domain": "Healthcare & MedTech",
                    "selected_at": datetime.utcnow().isoformat(),
                },
            ],
            "selected_count": 3,  # Already at limit 3/3 for testing disabled state!
            "created_at": datetime.utcnow().isoformat(),
            "updated_at": datetime.utcnow().isoformat(),
        },
        {
            "code": "PS-003",
            "title": "Edge Computer Vision Traffic Density Estimation",
            "description": "Deploy low-power edge computer vision algorithms on junction surveillance cameras to compute real-time queue lengths and emergency lane blockages.",
            "domain": "AI & Machine Learning",
            "max_limit": 2,
            "sponsor": "Smart City Innovation Fund",
            "difficulty": "Hard",
            "tags": ["YOLO", "Edge AI", "Computer Vision", "Python"],
            "is_active": True,
            "selected_teams": [],
            "selected_count": 0,
            "created_at": datetime.utcnow().isoformat(),
            "updated_at": datetime.utcnow().isoformat(),
        },
        {
            "code": "PS-004",
            "title": "Encrypted Inter-Hospital Patient Electronic Health Record Relay",
            "description": "Create a zero-trust, cryptographically verified inter-hospital medical data transfer pipe for ambulance handovers with biometric doctor authorization.",
            "domain": "Cybersecurity & Blockchain",
            "max_limit": 3,
            "sponsor": "CyberShield Health Alliance",
            "difficulty": "Medium",
            "tags": ["Cryptography", "EHR", "Zero-Trust", "Security"],
            "is_active": True,
            "selected_teams": [],
            "selected_count": 0,
            "created_at": datetime.utcnow().isoformat(),
            "updated_at": datetime.utcnow().isoformat(),
        },
        {
            "code": "PS-005",
            "title": "Citizen Warning Mobile App with Audible Green Corridor Proximity Siren",
            "description": "Cross-platform progressive web application that alerts civilian motorists within 500 meters of an approaching active green corridor ambulance to yield left.",
            "domain": "Web & Mobile Development",
            "max_limit": 4,
            "sponsor": "Civic Safety Initiative",
            "difficulty": "Easy",
            "tags": ["React Native", "PWA", "Geolocation", "Push Notifications"],
            "is_active": True,
            "selected_teams": [],
            "selected_count": 0,
            "created_at": datetime.utcnow().isoformat(),
            "updated_at": datetime.utcnow().isoformat(),
        },
    ]

    for item in demo_statements:
        await db.problem_statements.update_one(
            {"code": item["code"]},
            {"$set": item},
            upsert=True,
        )

    all_docs = await db.problem_statements.find({}).to_list(length=100)
    return {
        "status": "success",
        "message": f"Successfully seeded {len(demo_statements)} demo problem statements with domain limits.",
        "count": len(all_docs),
    }
