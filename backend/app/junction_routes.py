# -*- coding: utf-8 -*-
"""Junction Management API

Provides CRUD operations for Green Corridor junctions.
Only Admin and TMC Operator roles may access these endpoints.
"""

from fastapi import APIRouter, Request, HTTPException, status
from pydantic import BaseModel, Field
from typing import Dict, List

from app.database.mongodb import db
from app.utils.serializers import doc_to_dict
from app.models.junction_schema import JunctionSchema, Approach
from app.operations_routes import _require  # reuse permission helper

router = APIRouter(prefix="/api/junctions", tags=["Junction Management"])

# ---------- Pydantic Schemas for request/response ----------
class ApproachIn(BaseModel):
    signal_id: str = Field(..., description="Signal identifier for the approach")
    latitude: float = Field(..., description="Latitude of the approach point")
    longitude: float = Field(..., description="Longitude of the approach point")

class JunctionIn(BaseModel):
    junction_id: str = Field(..., description="Unique identifier, e.g. JUNC-001")
    name: str = Field(..., description="Human readable name")
    area: str = Field(..., description="Geographic area or neighbourhood of the junction")
    activation_radius_m: int = Field(..., ge=0, description="Activation radius in meters")
    active: bool = Field(True, description="Whether the junction participates in the corridor")
    approaches: Dict[str, ApproachIn] = Field(..., description="Mapping of directions (north/east/south/west) to approach data")

class JunctionOut(JunctionSchema):
    id: str = Field(..., alias="_id")

# ---------- Helper ----------
def _require_tmc(request: Request):
    # Allow admin, TMC supervisor, and TMC operator to manage junctions and signals
    _require(request, {"admin", "tmc-supervisor", "tmc-operator"})

# For read‑only access (GET) allow all roles
def _require_read(request: Request):
    _require(request, {"admin", "tmc-operator", "tmc-supervisor", "medical-officer", "driver"})

# ---------- CRUD Endpoints ----------
@router.post("", response_model=JunctionOut, summary="Create a new junction")
async def create_junction(junction: JunctionIn, request: Request):
    _require_tmc(request)
    doc = junction.dict()
    existing = await db.junctions.find_one({"junction_id": junction.junction_id})
    if existing:
        await db.junctions.update_one({"junction_id": junction.junction_id}, {"$set": doc})
    else:
        await db.junctions.insert_one(doc)
    created = await db.junctions.find_one({"junction_id": junction.junction_id})
    return doc_to_dict(created)

@router.get("", response_model=List[JunctionOut], summary="List all junctions")
async def list_junctions(request: Request, active: bool | None = None):
    _require_read(request)
    query = {}
    if active is not None:
        query["active"] = active
    docs = await db.junctions.find(query).to_list(length=500)
    return [doc_to_dict(d) for d in docs]

@router.get("/{junction_id}", response_model=JunctionOut, summary="Get a single junction")
async def get_junction(junction_id: str, request: Request):
    _require_read(request)
    doc = await db.junctions.find_one({"junction_id": junction_id})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Junction not found")
    return doc_to_dict(doc)

@router.put("/{junction_id}", response_model=JunctionOut, summary="Update a junction")
async def update_junction(junction_id: str, payload: JunctionIn, request: Request):
    _require_tmc(request)
    result = await db.junctions.update_one({"junction_id": junction_id}, {"$set": payload.dict()})
    if result.matched_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Junction not found")
    doc = await db.junctions.find_one({"junction_id": junction_id})
    return doc_to_dict(doc)

@router.delete("/{junction_id}", summary="Delete a junction")
async def delete_junction(junction_id: str, request: Request):
    _require_tmc(request)
    from bson import ObjectId
    query = {"junction_id": junction_id}
    if ObjectId.is_valid(junction_id):
        query = {"$or": [{"junction_id": junction_id}, {"_id": ObjectId(junction_id)}]}
    result = await db.junctions.delete_one(query)
    if result.deleted_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Junction not found")
    return {"status": "deleted", "junction_id": junction_id}

@router.patch("/{junction_id}/toggle", summary="Toggle junction active status")
async def toggle_junction_status(junction_id: str, request: Request):
    _require_tmc(request)
    from bson import ObjectId
    query = {"junction_id": junction_id}
    if ObjectId.is_valid(junction_id):
        query = {"$or": [{"junction_id": junction_id}, {"_id": ObjectId(junction_id)}]}
    junc = await db.junctions.find_one(query)
    if not junc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Junction not found")
    new_status = not junc.get("active", True)
    await db.junctions.update_one(query, {"$set": {"active": new_status}})
    updated = await db.junctions.find_one(query)
    return doc_to_dict(updated)
