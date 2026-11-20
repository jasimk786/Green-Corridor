import logging
from datetime import datetime
import re
import secrets
import string
from typing import Any, Dict, Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel

from app.database.mongodb import db
from app.models.schemas import (
    DriverApprovalSchema,
    HospitalRegistrationSchema,
    HospitalVerifySchema,
    MedicalOfficerCreateSchema,
    TmcCreateSchema,
    TmcRemovalSchema,
)
from app.utils.security import hash_password
from app.utils.serializers import doc_to_dict
from app.utils.email import send_credentials_email, send_removal_email

router = APIRouter(tags=["Onboarding"])
logger = logging.getLogger(__name__)


def _role(request: Request) -> str:
    r = str(getattr(request.state, "role", "")).strip().lower().replace("_", "-")
    if r in {"supervisor", "tmc-supervisor"}:
        return "tmc-supervisor"
    if r in {"operator", "tmc-operator"}:
        return "tmc-operator"
    return r


def _require(request: Request, roles: set[str]) -> None:
    current = _role(request)
    raw = str(getattr(request.state, "role", "")).strip().lower()
    if not getattr(request.state, "user_id", None):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    expanded_roles = set(roles)
    if "tmc-operator" in roles or "tmc-supervisor" in roles:
        expanded_roles.add("tmc")
    if "tmc-supervisor" in roles:
        expanded_roles.update({"tmc_supervisor", "supervisor", "tmc-supervisor"})
    if "tmc-operator" in roles:
        expanded_roles.update({"tmc_operator", "operator", "tmc-operator"})
    if "medical-officer" in roles:
        expanded_roles.update({"medical_officer", "doctor", "medical-officer"})

    if current not in expanded_roles and raw not in expanded_roles:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")


def _new_password() -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(14))


def _new_id(prefix: str) -> str:
    return f"{prefix}-{secrets.token_hex(4).upper()}"


async def _unique_id(field: str, prefix: str) -> str:
    while True:
        value = _new_id(prefix)
        if not await db.users.find_one({field: value}):
            # Check across collections that might use unique IDs like driverId.
            if not await db.drivers.find_one({field: value}) and not await db.medical_officers.find_one({field: value}):
                return value


async def _find_by_id(collection: Any, value: str) -> Optional[Dict[str, Any]]:
    document = None
    try:
        document = await collection.find_one({"_id": ObjectId(value)})
    except Exception:
        pass
    return document or await collection.find_one({"id": value})


async def _reset_user_password(user: Dict[str, Any], collection_name: str = "users") -> Dict[str, str]:
    password = _new_password()
    await getattr(db, collection_name).update_one(
        {"_id": user["_id"]},
        {"$set": {"password_hash": hash_password(password), "password": None, "updatedAt": datetime.utcnow()}},
    )
    return {"username": str(user.get("username") or user.get("email")), "role": str(user.get("role", "")), "temporaryPassword": password}


@router.get("/api/tmc/stats")
async def tmc_stats(request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    return {
        "activeEmergencies": await db.trips.count_documents({"status": "ACTIVE"}),
        "ambulances": max(
            await db.drivers.count_documents({"status": {"$in": ["ACTIVE", "APPROVED"]}}),
            await db.users.count_documents({"role": "driver", "status": {"$in": ["ACTIVE", "APPROVED"]}})
        ),
        "signals": await db.devices.count_documents({"type": {"$regex": "signal", "$options": "i"}}),
        "alerts": await db.audit_logs.count_documents({"module": {"$in": ["Emergency", "Alert"]}}),
    }


@router.post("/api/admin/tmc-users")
async def create_tmc(payload: TmcCreateSchema, request: Request):
    _require(request, {"admin"})
    role = "tmc-supervisor" if payload.tmcRole.lower() == "supervisor" else "tmc-operator"
    # Removed accounts are retained for audit history but must not block re-registration.
    identity_query = {
        "role": {"$in": ["tmc", "tmc-operator", "tmc-supervisor"]},
        "$or": [
            {"email": {"$regex": f"^{re.escape(str(payload.email))}$", "$options": "i"}},
            {"username": {"$regex": f"^{re.escape(payload.username)}$", "$options": "i"}},
        ],
    }
    existing = await db.tmc_users.find_one(identity_query)
    if existing and existing.get("status") != "REMOVED":
        raise HTTPException(status_code=409, detail="TMC email or username already exists")
    password = (payload.password.strip() if payload.password and payload.password.strip() else None) or _new_password()
    document = {
        "name": payload.name,
        "email": payload.email,
        "username": payload.username,
        "password_hash": hash_password(password),
        "role": role,
        "status": "ACTIVE",
        "createdBy": getattr(request.state, "user_id", None),
        "createdAt": datetime.utcnow(),
        "updatedAt": datetime.utcnow(),
    }
    import pymongo.errors
    try:
        if existing:
            await db.tmc_users.update_one(
                {"_id": existing["_id"]},
                {"$set": document, "$unset": {"removalReason": "", "removedAt": ""}},
            )
            account_id = str(existing["_id"])
        else:
            result = await db.tmc_users.insert_one(document)
            account_id = str(result.inserted_id)
    except pymongo.errors.DuplicateKeyError:
        raise HTTPException(status_code=409, detail="TMC email or username is already taken by another account")

    recipients = []
    if payload.email:
        recipients.append(str(payload.email).strip().lower())
    if payload.sendTo and payload.sendTo.strip():
        alt = payload.sendTo.strip().lower()
        if alt not in recipients:
            recipients.append(alt)

    delivered_to = []
    for r in recipients:
        try:
            ok = await send_credentials_email(r, payload.name, payload.username, password, role)
            if ok:
                delivered_to.append(r)
        except Exception as e:
            logger.error("Failed delivering credentials to %s: %s", r, e)

    email_sent = len(delivered_to) > 0
    sent_display = ", ".join(delivered_to) if delivered_to else ", ".join(recipients)
    return {"id": account_id, "username": payload.username, "role": role, "temporaryPassword": password, "emailSent": email_sent, "emailSentTo": sent_display}


@router.get("/api/admin/tmc-users")
async def list_tmc_users(request: Request):
    _require(request, {"admin"})
    documents = await db.users.find({"role": {"$in": ["tmc", "tmc-operator", "tmc-supervisor"]}}).sort("createdAt", -1).to_list(length=200)
    documents = await db.tmc_users.find().sort("createdAt", -1).to_list(length=200)
    result = []
    for document in documents:
        item = doc_to_dict(document)
        item.pop("password_hash", None)
        item.pop("password", None)
        result.append(item)
    return result


@router.post("/api/admin/tmc-users/{user_id}/remove")
async def remove_tmc_user(user_id: str, payload: TmcRemovalSchema, request: Request):
    _require(request, {"admin"})
    user = await _find_by_id(db.users, user_id)
    if not user or user.get("role") not in {"tmc", "tmc-operator", "tmc-supervisor"}:
        user = await _find_by_id(db.tmc_users, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="TMC user not found")
    now = datetime.utcnow()
    reason = payload.reason.strip()
    if len(reason) < 3:
        raise HTTPException(status_code=422, detail="Removal reason must be at least 3 characters")
    await db.tmc_users.update_one(
        {"_id": user["_id"]},
        {"$set": {"status": "REMOVED", "removalReason": reason, "removedAt": now, "updatedAt": now}},
    )
    await db.audit_logs.insert_one({
        "module": "TMC Users",
        "action": "REMOVE",
        "userId": str(getattr(request.state, "user_id", "")),
        "targetUserId": str(user.get("_id")),
        "targetUsername": user.get("username"),
        "reason": reason,
        "timestamp": now,
    })

    # Send removal notification email to the TMC user's registered email
    email_sent = False
    email_dest = user.get("email")
    removed_by_name = getattr(request.state, "name", None) or getattr(request.state, "username", None) or "System Administrator"
    if email_dest:
        try:
            email_sent = await send_removal_email(
                to=str(email_dest),
                name=user.get("name") or user.get("username") or "TMC User",
                username=user.get("username") or "",
                role=user.get("role") or "tmc",
                reason=reason,
                removed_by=str(removed_by_name)
            )
        except Exception as e:
            logger.error("Failed to send removal notification to %s: %s", email_dest, e)

    return {"message": "TMC user removed", "reason": reason, "emailSent": email_sent, "emailSentTo": email_dest or ""}


@router.post("/api/admin/tmc-users/{user_id}/reset-password")
async def reset_tmc_password(user_id: str, request: Request):
    _require(request, {"admin"})
    user = await _find_by_id(db.users, user_id)
    if not user or user.get("role") not in {"tmc", "tmc-operator", "tmc-supervisor"}:
        user = await _find_by_id(db.tmc_users, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="TMC user not found")
    return await _reset_user_password(user, "tmc_users")


@router.post("/api/hospitals/register")
async def register_hospital(payload: HospitalRegistrationSchema):
    if await db.hospitals.find_one({"registrationNumber": payload.registrationNumber}):
        raise HTTPException(status_code=409, detail="Hospital registration already exists")
    document = payload.model_dump()
    document.update({"status": "PENDING_TMC", "createdAt": datetime.utcnow(), "updatedAt": datetime.utcnow()})
    result = await db.hospitals.insert_one(document)
    return {"id": str(result.inserted_id), "status": "PENDING_TMC"}


@router.get("/api/tmc/pending-hospitals")
async def pending_hospitals(request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    documents = await db.hospitals.find({"status": "PENDING_TMC"}).sort("createdAt", -1).to_list(length=100)
    return [doc_to_dict(document) for document in documents]


@router.get("/api/tmc/verified-hospitals")
async def verified_hospitals(request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    documents = await db.hospitals.find({"status": "VERIFIED"}).sort("name", 1).to_list(length=200)
    return [doc_to_dict(document) for document in documents]


@router.post("/api/tmc/verify-hospital")
async def verify_hospital(payload: HospitalVerifySchema, request: Request):
    _require(request, {"tmc-operator", "tmc-supervisor"})
    hospital = await _find_by_id(db.hospitals, payload.hospitalId)
    if not hospital:
        raise HTTPException(status_code=404, detail="Hospital registration not found")
    next_status = "VERIFIED" if payload.approved else "REJECTED"
    await db.hospitals.update_one({"_id": hospital["_id"]}, {"$set": {"status": next_status, "verifiedBy": getattr(request.state, "user_id", None), "verificationReason": payload.reason, "updatedAt": datetime.utcnow()}})
    return {"id": payload.hospitalId, "status": next_status}


@router.post("/api/admin/medical-officers")
@router.post("/api/tmc/medical-officers")
async def create_medical_officer(payload: MedicalOfficerCreateSchema, request: Request):
    _require(request, {"admin", "tmc-supervisor", "tmc-operator"})
    hospital = await _find_by_id(db.hospitals, payload.hospitalId) if payload.hospitalId else None
    manual_hospital_name = (payload.hospitalName or "").strip()
    if not hospital and manual_hospital_name:
        hospital = await db.hospitals.find_one({"name": {"$regex": f"^{re.escape(manual_hospital_name)}$", "$options": "i"}})

    resolved_hosp_name = hospital.get("name") if hospital else (manual_hospital_name or "General Emergency Hospital")
    resolved_hosp_id = str(hospital.get("_id")) if hospital else (payload.hospitalId or None)

    email = payload.email.strip().lower()
    username = payload.username.strip()
    identity_query = {
        "$or": [
            {"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}},
            {"username": {"$regex": f"^{re.escape(username)}$", "$options": "i"}},
        ],
    }
    existing_user = await db.users.find_one(identity_query)
    existing_mo = await db.medical_officers.find_one(identity_query)
    active_account = None
    if existing_user and existing_user.get("status") != "REMOVED":
        active_account = existing_user
    elif existing_mo and existing_mo.get("status") != "REMOVED":
        active_account = existing_mo

    if active_account:
        field_conflict = "email" if active_account.get("email", "").lower() == email else "username"
        raise HTTPException(status_code=409, detail=f"Medical officer {field_conflict} '{active_account.get(field_conflict)}' already exists")

    password = (payload.password.strip() if payload.password and payload.password.strip() else None) or _new_password()
    now = datetime.utcnow()
    document = {
        "name": payload.name.strip(),
        "email": email,
        "username": username,
        "phone": getattr(payload, "phone", None),
        "hospitalId": resolved_hosp_id,
        "hospitalName": resolved_hosp_name,
        "hospitalVerified": True if hospital else False,
        "password_hash": hash_password(password),
        "role": "medical-officer",
        "status": "ACTIVE",
        "mustChangePassword": False,
        "createdBy": getattr(request.state, "user_id", None),
        "createdAt": now,
        "updatedAt": now,
    }

    result = await db.medical_officers.insert_one(document.copy())
    account_id = str(result.inserted_id)
    document["_id"] = result.inserted_id

    # Sync to users collection so credentials work everywhere
    user_doc = document.copy()
    await db.users.update_one(
        {"$or": [{"_id": result.inserted_id}, {"email": email}, {"username": username}]},
        {"$set": user_doc},
        upsert=True
    )

    recipients = []
    if email:
        recipients.append(email)
    if payload.sendTo and payload.sendTo.strip():
        alt = payload.sendTo.strip().lower()
        if alt not in recipients:
            recipients.append(alt)

    delivered_to = []
    for r in recipients:
        try:
            ok = await send_credentials_email(r, payload.name, username, password, "medical-officer")
            if ok:
                delivered_to.append(r)
        except Exception as e:
            logger.error("Failed delivering medical officer credentials to %s: %s", r, e)

    email_sent = len(delivered_to) > 0
    sent_display = ", ".join(delivered_to) if delivered_to else ", ".join(recipients)

    return {
        "id": account_id,
        "name": payload.name,
        "username": username,
        "email": email,
        "role": "medical-officer",
        "hospitalId": resolved_hosp_id,
        "hospitalName": resolved_hosp_name,
        "temporaryPassword": password,
        "emailSent": email_sent,
        "emailSentTo": sent_display,
        "status": "ACTIVE"
    }


@router.get("/api/tmc/medical-officers")
@router.get("/api/admin/medical-officers")
async def list_medical_officers(request: Request):
    _require(request, {"admin", "tmc-supervisor", "tmc-operator"})
    mo_docs = await db.medical_officers.find().sort("createdAt", -1).to_list(length=300)
    user_mo_docs = await db.users.find({"role": "medical-officer"}).sort("createdAt", -1).to_list(length=300)
    
    seen_ids = set()
    result = []
    for doc in mo_docs + user_mo_docs:
        doc_id = str(doc.get("_id"))
        email = doc.get("email", "").lower()
        if doc_id in seen_ids or (email and email in seen_ids):
            continue
        seen_ids.add(doc_id)
        if email:
            seen_ids.add(email)

        item = doc_to_dict(doc)
        item.pop("password_hash", None)
        item.pop("password", None)
        if not item.get("hospitalName") and item.get("hospitalId"):
            hosp = await _find_by_id(db.hospitals, str(item.get("hospitalId")))
            if hosp:
                item["hospitalName"] = hosp.get("name")
        result.append(item)
    return result


@router.post("/api/admin/medical-officers/{user_id}/reset-password")
@router.post("/api/tmc/medical-officers/{user_id}/reset-password")
async def reset_medical_officer_password(user_id: str, request: Request):
    _require(request, {"admin", "tmc-supervisor"})
    user = await _find_by_id(db.users, user_id)
    if not user or user.get("role") != "medical-officer":
        user = await _find_by_id(db.medical_officers, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Medical officer not found")
    res = await _reset_user_password(user, "medical_officers")
    await db.users.update_one(
        {"$or": [{"_id": user["_id"]}, {"email": user.get("email")}, {"username": user.get("username")}]},
        {"$set": {"password_hash": hash_password(res["temporaryPassword"]), "updatedAt": datetime.utcnow()}}
    )
    email_dest = user.get("email")
    if email_dest:
        try:
            sent = await send_credentials_email(
                to=email_dest,
                name=user.get("name") or user.get("username") or "Medical Officer",
                username=user.get("username") or res["username"],
                password=res["temporaryPassword"],
                role="medical-officer"
            )
            res["emailSent"] = sent
            res["emailSentTo"] = email_dest
        except Exception as e:
            logger.error("Failed to email reset password to %s: %s", email_dest, e)
    return res


@router.post("/api/admin/medical-officers/{user_id}/remove")
@router.post("/api/tmc/medical-officers/{user_id}/remove")
async def remove_medical_officer(user_id: str, payload: TmcRemovalSchema, request: Request):
    _require(request, {"admin", "tmc-supervisor"})
    user = await _find_by_id(db.users, user_id)
    if not user or user.get("role") != "medical-officer":
        user = await _find_by_id(db.medical_officers, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Medical officer not found")
    reason = payload.reason.strip()
    now = datetime.utcnow()
    username = user.get("username")
    update_data = {
        "status": "REMOVED",
        "is_active": False,
        "removalReason": reason,
        "removedAt": now,
        "updatedAt": now,
    }
    await db.medical_officers.update_one({"_id": user["_id"]}, {"$set": update_data})
    await db.users.update_one({"_id": user["_id"]}, {"$set": update_data})
    if username:
        await db.medical_officers.update_many({"username": username}, {"$set": update_data})
        await db.users.update_many({"username": username}, {"$set": update_data})

    await db.audit_logs.insert_one({
        "module": "Medical Officers",
        "action": "REMOVE",
        "userId": str(getattr(request.state, "user_id", "")),
        "targetUserId": str(user.get("_id")),
        "targetUsername": username,
        "reason": reason,
        "timestamp": now,
    })

    # Send removal notification email to the officer's registered email
    email_sent = False
    email_dest = (
        user.get("email")
        or user.get("contactEmail")
        or user.get("contact_email")
        or user.get("sendTo")
    )
    if not email_dest and username:
        other_doc = await db.users.find_one({"username": username}) or await db.medical_officers.find_one({"username": username})
        if other_doc:
            email_dest = other_doc.get("email") or other_doc.get("contactEmail") or other_doc.get("sendTo")
    removed_by_name = getattr(request.state, "name", None) or getattr(request.state, "username", None) or "TMC Operations Command"
    if email_dest:
        try:
            email_sent = await send_removal_email(
                to=email_dest,
                name=user.get("name") or username or "Medical Officer",
                username=username or "",
                role="medical-officer",
                reason=reason,
                removed_by=str(removed_by_name)
            )
        except Exception as e:
            logger.error("Failed to send removal notification to %s: %s", email_dest, e)

    return {"message": "Medical officer removed", "reason": reason, "emailSent": email_sent, "emailSentTo": email_dest or ""}


@router.get("/api/medical-officer/pending-drivers")
async def medical_officer_pending_drivers(request: Request):
    _require(request, {"medical-officer"})
    hospital_id = getattr(request.state, "hospital_id", None)
    query = {"status": "PENDING"}
    if hospital_id:
        query["hospitalId"] = hospital_id
    documents = await db.drivers.find(query).sort("createdAt", -1).to_list(length=100)
    return [doc_to_dict(document) for document in documents]


@router.post("/api/medical-officer/approve-driver")
async def approve_driver(payload: DriverApprovalSchema, request: Request):
    _require(request, {"medical-officer"})
    driver = await _find_by_id(db.users, payload.driverId)
    if not driver or driver.get("role") != "driver":
        driver = await _find_by_id(db.drivers, payload.driverId)
    if not driver:
        raise HTTPException(status_code=404, detail="Driver registration not found")
    driver_id = await _unique_id("driverId", "DRV")
    ambulance_id = payload.ambulanceId or await _unique_id("ambulanceId", "AMB")
    password = _new_password()
    await db.drivers.update_one({"_id": driver["_id"]}, {"$set": {"status": "ACTIVE", "driverId": driver_id, "ambulanceId": ambulance_id, "ambulanceNumber": ambulance_id, "password_hash": hash_password(password), "approvedBy": getattr(request.state, "user_id", None), "updatedAt": datetime.utcnow()}})
    return {"driverId": driver_id, "ambulanceId": ambulance_id, "temporaryPassword": password, "message": "Credentials issued once. Store them securely and provide them to the driver."}



@router.get("/api/driver/profile")
async def get_driver_profile(request: Request):
    user_id = getattr(request.state, "user_id", None)
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
        
    driver = None
    if ObjectId.is_valid(str(user_id)):
        try:
            driver = await db.drivers.find_one({"_id": ObjectId(user_id)})
        except Exception:
            pass
    if not driver:
        driver = await db.drivers.find_one({"$or": [{"_id": str(user_id)}, {"id": str(user_id)}, {"driverId": str(user_id)}]})
    if not driver and ObjectId.is_valid(str(user_id)):
        driver = await db.users.find_one({"_id": ObjectId(user_id)})
    if not driver:
        driver = await db.users.find_one({"$or": [{"_id": str(user_id)}, {"id": str(user_id)}]})

    amb_number = driver.get("ambulanceNumber") if driver else None
    amb_id = driver.get("ambulanceId") if driver else None
    ambulance = None
    if amb_number or amb_id:
        ambulance = await db.ambulances.find_one({"$or": [{"vehicleNumber": amb_number}, {"ambulanceId": amb_id}, {"id": amb_id}]})

    hospital = None
    hosp_id = driver.get("hospitalId") if driver else None
    if hosp_id:
        hospital = await _find_by_id(db.hospitals, hosp_id)

    clean_filters = []
    if driver:
        clean_filters.extend([{"driverId": str(driver.get("_id"))}, {"driverCode": str(driver.get("driverId", ""))}])
    clean_filters.append({"driverId": str(user_id)})
    if amb_number:
        clean_filters.append({"ambulanceNumber": amb_number})

    active_trip_doc = await db.trips.find_one({"$or": clean_filters, "status": "ACTIVE"})

    return {
        "driver": doc_to_dict(driver) if driver else {"id": str(user_id), "name": "Driver", "status": "ACTIVE", "role": "driver"},
        "ambulance": doc_to_dict(ambulance) if ambulance else {
            "vehicleNumber": amb_number or "KA-09-EM-108",
            "vehicleType": "Advanced Life Support (ALS)",
            "status": "Available"
        },
        "hospital": doc_to_dict(hospital) if hospital else None,
        "activeTrip": doc_to_dict(active_trip_doc) if active_trip_doc else None
    }


class DriverProfileUpdatePayload(BaseModel):
    name: Optional[str] = None
    mobileNumber: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[str] = None
    dob: Optional[str] = None
    gender: Optional[str] = None
    avatarUrl: Optional[str] = None


@router.put("/api/driver/profile")
@router.patch("/api/driver/profile")
async def update_driver_profile(payload: DriverProfileUpdatePayload, request: Request):
    user_id = getattr(request.state, "user_id", None)
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    role = str(getattr(request.state, "role", "")).lower()
    if role not in {"driver", "admin"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only driver or authorized admin may update this profile")

    # Locate driver record
    driver = None
    if ObjectId.is_valid(str(user_id)):
        try:
            driver = await db.drivers.find_one({"_id": ObjectId(user_id)})
        except Exception:
            pass
    if not driver:
        driver = await db.drivers.find_one({"$or": [{"_id": str(user_id)}, {"id": str(user_id)}, {"driverId": str(user_id)}]})
    if not driver and ObjectId.is_valid(str(user_id)):
        driver = await db.users.find_one({"_id": ObjectId(user_id)})
    if not driver:
        driver = await db.users.find_one({"$or": [{"_id": str(user_id)}, {"id": str(user_id)}]})

    if not driver:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Driver record not found")

    update_fields: Dict[str, Any] = {}
    if payload.name is not None and payload.name.strip():
        update_fields["name"] = payload.name.strip()
    
    phone_val = payload.mobileNumber or payload.phone
    if phone_val is not None:
        clean_phone = phone_val.strip()
        if clean_phone:
            # Check for duplicate phone across other drivers/users
            existing_phone = await db.users.find_one({
                "_id": {"$ne": driver["_id"]},
                "$or": [{"mobileNumber": clean_phone}, {"phone": clean_phone}]
            })
            if existing_phone:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Phone number is already associated with another account")
            update_fields["mobileNumber"] = clean_phone
            update_fields["phone"] = clean_phone

    if payload.address is not None:
        update_fields["address"] = payload.address.strip()
    if payload.city is not None:
        update_fields["city"] = payload.city.strip()
    if payload.state is not None:
        update_fields["state"] = payload.state.strip()
    if payload.pincode is not None:
        update_fields["pincode"] = payload.pincode.strip()
    if payload.dob is not None:
        update_fields["dob"] = payload.dob.strip()
    if payload.gender is not None:
        update_fields["gender"] = payload.gender.strip()
    if payload.avatarUrl is not None:
        update_fields["avatarUrl"] = payload.avatarUrl.strip()

    if not update_fields:
        return {"message": "No profile changes provided", "driver": doc_to_dict(driver)}

    update_fields["updatedAt"] = datetime.utcnow()

    # Update in drivers collection
    await db.drivers.update_one({"_id": driver["_id"]}, {"$set": update_fields})
    if driver.get("driverId"):
        await db.drivers.update_many({"driverId": driver["driverId"]}, {"$set": update_fields})

    # Synchronize relevant user account fields in users collection
    user_sync_fields = {k: v for k, v in update_fields.items() if k in {"name", "phone", "mobileNumber", "address", "city", "state", "pincode", "avatarUrl", "updatedAt"}}
    await db.users.update_one({"_id": driver["_id"]}, {"$set": user_sync_fields})
    if driver.get("driverId"):
        await db.users.update_many({"driverId": driver["driverId"]}, {"$set": user_sync_fields})
    if driver.get("email"):
        await db.users.update_many({"email": driver["email"]}, {"$set": user_sync_fields})

    # Return updated document
    updated_driver = await db.drivers.find_one({"_id": driver["_id"]}) or await db.users.find_one({"_id": driver["_id"]})
    updated_dict = doc_to_dict(updated_driver)

    # Centralized Real-time Synchronization across all portals
    try:
        from app.realtime.event_broadcaster import broadcaster
        broadcast_payload = {
            "driverId": driver.get("driverId") or str(driver["_id"]),
            "id": str(driver["_id"]),
            "name": updated_dict.get("name"),
            "phone": updated_dict.get("phone") or updated_dict.get("mobileNumber"),
            "mobileNumber": updated_dict.get("mobileNumber") or updated_dict.get("phone"),
            "address": updated_dict.get("address"),
            "city": updated_dict.get("city"),
            "state": updated_dict.get("state"),
            "pincode": updated_dict.get("pincode"),
            "avatarUrl": updated_dict.get("avatarUrl"),
            "ambulanceId": updated_dict.get("ambulanceId") or updated_dict.get("assignedAmbulanceId"),
            "updatedAt": datetime.utcnow().isoformat()
        }
        await broadcaster.broadcast("driver:profile_updated", broadcast_payload)
    except Exception as e:
        logger.error(f"Failed to broadcast driver profile update: {e}")

    return {
        "message": "Driver profile updated successfully",
        "driver": updated_dict
    }
