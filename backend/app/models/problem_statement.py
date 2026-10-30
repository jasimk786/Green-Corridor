from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any
from datetime import datetime


class TeamSelection(BaseModel):
    team_id: str
    team_name: str
    team_domain: str
    selected_at: Optional[str] = None


class ProblemStatementCreate(BaseModel):
    code: Optional[str] = None
    title: str = Field(..., min_length=3, max_length=250)
    description: str = Field(..., min_length=5)
    domain: str = Field(..., min_length=2)
    max_limit: int = Field(3, ge=1, le=100, description="Max number of teams allowed to select this problem")
    sponsor: Optional[str] = "Green Corridor Innovation Lab"
    difficulty: Optional[str] = "Intermediate"
    tags: Optional[List[str]] = []
    is_active: Optional[bool] = True


class ProblemStatementUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    domain: Optional[str] = None
    max_limit: Optional[int] = Field(None, ge=1, le=100)
    sponsor: Optional[str] = None
    difficulty: Optional[str] = None
    tags: Optional[List[str]] = None
    is_active: Optional[bool] = None


class TeamSelectRequest(BaseModel):
    team_id: str = Field(..., min_length=1)
    team_name: str = Field(..., min_length=1)
    team_domain: str = Field(..., min_length=1)


class TeamUnselectRequest(BaseModel):
    team_id: str = Field(..., min_length=1)
