from pydantic import BaseModel, Field, ConfigDict
from typing import Dict

class Approach(BaseModel):
    signal_id: str
    latitude: float
    longitude: float

class JunctionSchema(BaseModel):
    junction_id: str = Field(..., description="Unique identifier for the junction, e.g., JUNC-001")
    name: str = Field(..., description="Human readable name for the junction")
    area: str = Field(..., description="Geographic area or neighbourhood of the junction")
    activation_radius_m: int = Field(..., ge=0, description="Radius in meters within which the ambulance can request priority")
    active: bool = Field(True, description="Whether this junction participates in Green Corridor")
    approaches: Dict[str, Approach] = Field(
        ..., description="Mapping of directions (north/east/south/west) to their signal configuration"
    )

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "junction_id": "JUNC-001",
                "name": "Main Junction",
                "activation_radius_m": 500,
                "active": True,
                "approaches": {
                    "north": {"signal_id": "SIG-N-001", "latitude": 12.345678, "longitude": 76.543210},
                    "east": {"signal_id": "SIG-E-001", "latitude": 12.345700, "longitude": 76.543250},
                    "south": {"signal_id": "SIG-S-001", "latitude": 12.345620, "longitude": 76.543210},
                    "west": {"signal_id": "SIG-W-001", "latitude": 12.345678, "longitude": 76.543150}
                }
            }
        }
    )
