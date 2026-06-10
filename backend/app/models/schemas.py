from pydantic import BaseModel, EmailStr, Field
from typing import Optional


class DriverSignup(BaseModel):
    name: str
    email: EmailStr
    phone: str
    licenseId: str
    ambulanceNumber: Optional[str] = None
    password: str


class LoginSchema(BaseModel):
    email: EmailStr
    password: str


class ApproveRejectSchema(BaseModel):
    driverId: str


class UserOut(BaseModel):
    id: str
    name: str
    email: EmailStr
    phone: str
    licenseId: str
    ambulanceNumber: Optional[str]
    status: str
    role: Optional[str]
    createdAt: Optional[str]
    updatedAt: Optional[str]

    class Config:
        orm_mode = True
