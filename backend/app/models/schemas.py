from pydantic import BaseModel, EmailStr, Field, field_validator, ConfigDict
from typing import Optional


class DriverSignup(BaseModel):
    name: str
    email: EmailStr
    phone: str
    licenseId: str
    ambulanceNumber: Optional[str] = None
    password: str
    # Anti-bot honeypot field (must remain empty for human users)
    honeypot: Optional[str] = None


class LoginSchema(BaseModel):
    email: Optional[str] = None
    username: Optional[str] = None
    password: str
    role: Optional[str] = None
    driverId: Optional[str] = None
    ambulanceId: Optional[str] = None

    @property
    def identifier(self) -> Optional[str]:
        return self.email or self.username or self.driverId


class ApproveRejectSchema(BaseModel):
    driverId: str


class TmcCreateSchema(BaseModel):
    name: str
    email: EmailStr
    username: str
    tmcRole: str = "operator"
    password: Optional[str] = None
    sendTo: Optional[str] = None


class TmcRemovalSchema(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)


class HospitalRegistrationSchema(BaseModel):
    name: str
    email: EmailStr
    phone: str
    address: str
    registrationNumber: str


class HospitalVerifySchema(BaseModel):
    hospitalId: str
    approved: bool = True
    reason: Optional[str] = None


class MedicalOfficerCreateSchema(BaseModel):
    hospitalId: Optional[str] = None
    hospitalName: Optional[str] = None
    name: str
    email: EmailStr
    username: str
    phone: Optional[str] = None
    password: Optional[str] = None
    sendTo: Optional[EmailStr] = None

    @field_validator("sendTo", "hospitalId", "hospitalName", "phone", "password", mode="before")
    @classmethod
    def empty_str_to_none(cls, v):
        if isinstance(v, str) and not v.strip():
            return None
        return v


class DriverApprovalSchema(BaseModel):
    driverId: str
    ambulanceId: Optional[str] = None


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

    model_config = ConfigDict(from_attributes=True)


# Audit Log Models
class AuditLog(BaseModel):
    id: str
    timestamp: str
    user: Optional[str] = None
    role: Optional[str] = None
    action: str
    module: str
    reason: Optional[str] = None
    details: Optional[str] = None
    ip_address: Optional[str] = None
    success: bool = True

    model_config = ConfigDict(from_attributes=True)


class AuditSearchFilters(BaseModel):
    user: Optional[str] = None
    role: Optional[str] = None
    action: Optional[str] = None
    module: Optional[str] = None
    date_from: Optional[str] = None
    date_to: Optional[str] = None


class AuditLogCreate(BaseModel):
    action: str
    module: str
    reason: Optional[str] = None
    details: Optional[str] = None
    success: bool = True
    user: Optional[str] = None
    role: Optional[str] = None


class MODriverRegistrationSchema(BaseModel):
    name: str
    mobileNumber: str
    email: EmailStr
    address: str
    licenseNumber: str
    licenseExpiry: str
    drivingExperience: str
    employmentId: str
    driverId: str
    ambulanceId: str
    password: str


class MOAmbulanceRegistrationSchema(BaseModel):
    vehicleNumber: str
    vehicleType: str
    vehicleModel: str
    insuranceExpiry: str
    fitnessExpiry: str
    baseLocation: str
    status: str = "Available"


class MOAssignDriverSchema(BaseModel):
    driverId: str
    ambulanceId: str
