from datetime import datetime
import secrets
import string
import re
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel

from app.database.mongodb import db
from app.models.schemas import MODriverRegistrationSchema, MOAmbulanceRegistrationSchema, MOAssignDriverSchema
from app.utils.security import hash_password
from app.utils.serializers import doc_to_dict
from app.utils.email import send_credentials_email

router = APIRouter(prefix="/api/medical-officer", tags=["Medical Officer"])

def _require_mo(request: Request):
    if not getattr(request.state, "user_id", None):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    if getattr(request.state, "role", None) != "medical-officer":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Medical Officer access required")

def _new_password() -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(14))

async def _unique_id(field: str, prefix: str) -> str:
    while True:
        value = f"{prefix}-{secrets.token_hex(4).upper()}"
        if not await db.users.find_one({field: value}) and not await db.drivers.find_one({field: value}) and not await db.ambulances.find_one({field: value}):
            return value

@router.get("/hospitals")
async def get_mo_hospitals(request: Request):
    _require_mo(request)
    hospital_id = getattr(request.state, "hospital_id", None)
    query = {}
    if hospital_id:
        from bson import ObjectId
        try:
            query = {"_id": ObjectId(hospital_id)}
        except:
            query = {"id": hospital_id}
    docs = await db.hospitals.find(query).to_list(length=10)
    return [doc_to_dict(doc) for doc in docs]

@router.put("/hospitals/{hospital_id}")
async def update_mo_hospital(hospital_id: str, request: Request):
    _require_mo(request)
    user_hospital_id = getattr(request.state, "hospital_id", None)
    user_role = getattr(request.state, "role", None)
    # IDOR Prevention: Medical Officers may only modify their assigned hospital profile
    if user_role != "admin" and user_hospital_id and str(user_hospital_id) != str(hospital_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Cannot modify another hospital's profile")
    # Get JSON payload
    data = await request.json()
    
    from bson import ObjectId
    try:
        query = {"_id": ObjectId(hospital_id)}
    except:
        query = {"id": hospital_id}
        
    # Remove fields we don't want to accidentally override like _id
    update_data = {k: v for k, v in data.items() if k not in ["_id", "id"]}
    
    result = await db.hospitals.update_one(query, {"$set": update_data})
    
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Hospital not found")
        
    updated_doc = await db.hospitals.find_one(query)
    return doc_to_dict(updated_doc)

@router.get("/ambulances")
async def get_mo_ambulances(request: Request):
    _require_mo(request)
    hospital_id = getattr(request.state, "hospital_id", None)
    query = {}
    if hospital_id:
        query["hospitalId"] = hospital_id
    docs = await db.ambulances.find(query).to_list(length=100)
    return [doc_to_dict(doc) for doc in docs]

@router.get("/drivers")
async def get_mo_drivers(request: Request):
    _require_mo(request)
    hospital_id = getattr(request.state, "hospital_id", None)
    query = {"role": "driver"}
    if hospital_id:
        query["hospitalId"] = hospital_id
    
    docs = await db.drivers.find(query).to_list(length=100)
    # also search in users collection just in case
    user_docs = await db.users.find(query).to_list(length=100)
    
    combined = {str(d.get("_id")): d for d in user_docs + docs}
    
    result = []
    for doc in combined.values():
        d_dict = doc_to_dict(doc)
        st = str(d_dict.get("status") or "ACTIVE").strip()
        d_dict["status"] = "Active" if st.upper() in {"ACTIVE", "APPROVED", "AVAILABLE"} else ("Inactive" if st.upper() in {"INACTIVE", "DISABLED", "SUSPENDED"} else st)
        result.append(d_dict)
    return result

@router.post("/register-driver")
async def register_driver(payload: MODriverRegistrationSchema, request: Request):
    _require_mo(request)
    
    if await db.users.find_one({"email": payload.email}) or await db.drivers.find_one({"email": payload.email}):
        raise HTTPException(status_code=409, detail="Email already registered")
        
    if await db.users.find_one({"licenseNumber": payload.licenseNumber}) or await db.drivers.find_one({"licenseNumber": payload.licenseNumber}):
        raise HTTPException(status_code=409, detail="License number already registered")
        
    driver_id = payload.driverId if payload.driverId else await _unique_id("id", "DRV")
    password = payload.password if payload.password else _new_password()
    hospital_id = getattr(request.state, "hospital_id", None)
    
    doc = payload.dict()
    doc.pop("password", None)
    doc["id"] = driver_id
    doc["driverId"] = driver_id
    doc["username"] = driver_id
    doc["password_hash"] = hash_password(password)
    doc["role"] = "driver"
    doc["status"] = "ACTIVE"
    doc["hospitalId"] = hospital_id
    doc["assignedAmbulanceId"] = payload.ambulanceId if payload.ambulanceId else None
    doc["createdAt"] = datetime.utcnow()
    doc["updatedAt"] = datetime.utcnow()
    doc["mustChangePassword"] = True
    
    await db.users.insert_one(doc)
    await db.drivers.insert_one(doc.copy())

    # Ensure assigned ambulance exists in municipal fleet and is linked to driver
    if payload.ambulanceId and payload.ambulanceId.strip():
        amb_id = payload.ambulanceId.strip()
        amb_regex = f"^{re.escape(amb_id)}$"
        existing_amb = await db.ambulances.find_one({
            "$or": [
                {"id": {"$regex": amb_regex, "$options": "i"}},
                {"ambulanceId": {"$regex": amb_regex, "$options": "i"}},
                {"vehicleNumber": {"$regex": amb_regex, "$options": "i"}}
            ]
        })
        if existing_amb:
            await db.ambulances.update_one(
                {"_id": existing_amb["_id"]},
                {"$set": {
                    "assignedDriverId": driver_id,
                    "hospitalId": hospital_id or existing_amb.get("hospitalId"),
                    "updatedAt": datetime.utcnow()
                }}
            )
        else:
            hosp = None
            if hospital_id and ObjectId.is_valid(hospital_id):
                hosp = await db.hospitals.find_one({"_id": ObjectId(hospital_id)})
            hosp_name = (hosp.get("name") if hosp else None) or "Mission Hospital"
            new_amb = {
                "id": amb_id,
                "ambulanceId": amb_id,
                "vehicleNumber": amb_id,
                "vehicleType": "ALS",
                "hospitalId": hospital_id,
                "hospitalName": hosp_name,
                "assignedDriverId": driver_id,
                "status": "Available",
                "createdAt": datetime.utcnow(),
                "updatedAt": datetime.utcnow()
            }
            await db.ambulances.insert_one(new_amb)
    
    email_sent = await send_credentials_email(
        to=payload.email,
        name=payload.name,
        username=driver_id,
        password=password,
        role="driver",
        ambulance_id=payload.ambulanceId
    )
    
    return {
        "driverId": driver_id,
        "ambulanceId": payload.ambulanceId,
        "temporaryPassword": password,
        "emailSent": email_sent,
        "message": "Driver registered successfully. Please provide these credentials to the driver."
    }

@router.post("/register-ambulance")
async def register_ambulance(payload: MOAmbulanceRegistrationSchema, request: Request):
    _require_mo(request)
    
    if await db.ambulances.find_one({"vehicleNumber": payload.vehicleNumber}):
        raise HTTPException(status_code=409, detail="Vehicle number already registered")
        
    ambulance_id = await _unique_id("id", "AMB")
    hospital_id = getattr(request.state, "hospital_id", None)
    
    doc = payload.dict()
    doc["id"] = ambulance_id
    doc["ambulanceId"] = ambulance_id
    doc["hospitalId"] = hospital_id
    doc["assignedDriverId"] = None
    doc["createdAt"] = datetime.utcnow()
    doc["updatedAt"] = datetime.utcnow()
    
    await db.ambulances.insert_one(doc)
    
    return {
        "ambulanceId": ambulance_id,
        "message": "Ambulance registered successfully."
    }

@router.post("/assign-driver")
async def assign_driver(payload: MOAssignDriverSchema, request: Request):
    _require_mo(request)
    
    driver = await db.drivers.find_one({"id": payload.driverId})
    if not driver:
        driver = await db.users.find_one({"id": payload.driverId})
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
        
    driver_status = str(driver.get("status") or "").strip().upper()
    if driver_status not in {"ACTIVE", "APPROVED", "AVAILABLE"}:
        raise HTTPException(status_code=400, detail="Only active drivers can be assigned")
        
    ambulance = await db.ambulances.find_one({"id": payload.ambulanceId})
    if not ambulance:
        raise HTTPException(status_code=404, detail="Ambulance not found")
        
    if ambulance.get("status") not in ["Available", "On Trip", "Emergency"]:
        raise HTTPException(status_code=400, detail="Ambulance is not available for assignment")
        
    # Check if driver or ambulance are on active trips before reassignment
    active_driver_trip = await db.trips.find_one({"driverId": str(driver.get("_id", payload.driverId)), "status": "ACTIVE"})
    if active_driver_trip and active_driver_trip.get("ambulanceNumber") != ambulance.get("vehicleNumber"):
        raise HTTPException(status_code=400, detail="Driver is currently on an active trip in another ambulance")

    active_amb_trip = await db.trips.find_one({"ambulanceNumber": ambulance.get("vehicleNumber"), "status": "ACTIVE"})
    if active_amb_trip and str(active_amb_trip.get("driverId")) != str(driver.get("_id", payload.driverId)):
        raise HTTPException(status_code=400, detail="Ambulance is currently on an active trip with another driver")
        
    # Clear previous assignments for this driver and ambulance
    await db.drivers.update_many({"assignedAmbulanceId": payload.ambulanceId}, {"$set": {"assignedAmbulanceId": None}})
    await db.ambulances.update_many({"assignedDriverId": payload.driverId}, {"$set": {"assignedDriverId": None}})
    await db.users.update_many({"assignedAmbulanceId": payload.ambulanceId}, {"$set": {"assignedAmbulanceId": None}})
    
    # Assign them to each other
    await db.drivers.update_one({"id": payload.driverId}, {"$set": {"assignedAmbulanceId": payload.ambulanceId, "ambulanceNumber": ambulance.get("vehicleNumber")}})
    await db.users.update_one({"id": payload.driverId}, {"$set": {"assignedAmbulanceId": payload.ambulanceId, "ambulanceNumber": ambulance.get("vehicleNumber")}})
    await db.ambulances.update_one({"id": payload.ambulanceId}, {"$set": {"assignedDriverId": payload.driverId}})
    
    return {"message": "Driver assigned to ambulance successfully"}

@router.delete("/drivers/{driver_id}")
async def delete_driver(driver_id: str, request: Request):
    _require_mo(request)
    hospital_id = getattr(request.state, "hospital_id", None)
    
    from bson import ObjectId
    from bson.errors import InvalidId
    query = [{"id": driver_id}, {"driverId": driver_id}]
    try:
        query.append({"_id": ObjectId(driver_id)})
    except InvalidId:
        pass
        
    final_query = {"$or": query}
    driver = await db.drivers.find_one(final_query)
    
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
        
    if hospital_id and driver.get("hospitalId") != hospital_id:
        raise HTTPException(status_code=403, detail="Not authorized to delete this driver")
        
    # Free up the assigned ambulance if any
    amb_id = driver.get("assignedAmbulanceId")
    if amb_id:
        await db.ambulances.update_many({"id": amb_id}, {"$set": {"assignedDriverId": None}})
        
    # Delete from both collections using the _id to be absolutely sure we hit the right one
    real_id = driver.get("_id")
    await db.drivers.delete_one({"_id": real_id})
    await db.users.delete_one({"_id": real_id})
    
    return {"message": "Driver permanently deleted"}

@router.put("/drivers/{driver_id}")
async def update_mo_driver(driver_id: str, payload: dict, request: Request):
    _require_mo(request)
    hospital_id = getattr(request.state, "hospital_id", None)
    
    query = [{"id": driver_id}, {"driverId": driver_id}]
    from bson import ObjectId
    from bson.errors import InvalidId
    try:
        query.append({"_id": ObjectId(driver_id)})
    except InvalidId:
        pass
        
    driver = await db.drivers.find_one({"$or": query})
    if not driver:
        driver = await db.users.find_one({"$or": query})
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
        
    if hospital_id and driver.get("hospitalId") and driver.get("hospitalId") != hospital_id:
        raise HTTPException(status_code=403, detail="Not authorized to update this driver")
        
    update_data = {}
    for field in ["name", "mobileNumber", "phone", "licenseNumber", "licenseExpiry", "drivingExperience", "employmentId", "address"]:
        if field in payload and payload[field] is not None:
            update_data[field] = payload[field]
            
    if "status" in payload:
        st = str(payload["status"]).strip()
        update_data["status"] = "ACTIVE" if st.upper() in {"ACTIVE", "APPROVED", "AVAILABLE"} else "INACTIVE"
        
    if "ambulanceId" in payload or "assignedAmbulanceId" in payload:
        new_amb = (payload.get("ambulanceId") or payload.get("assignedAmbulanceId") or "").strip()
        update_data["assignedAmbulanceId"] = new_amb if new_amb else None
        
    update_data["updatedAt"] = datetime.utcnow()
    
    real_id = driver.get("_id")
    await db.drivers.update_one({"_id": real_id}, {"$set": update_data})
    await db.users.update_one({"_id": real_id}, {"$set": update_data})
    
    return {"message": "Driver updated successfully"}

@router.get("/trip-logs")
async def get_mo_trip_logs(request: Request):
    _require_mo(request)
    hospital_id = getattr(request.state, "hospital_id", None)
    query = {}
    if hospital_id:
        query["hospitalId"] = hospital_id
    docs = await db.trips.find(query).sort("startedAt", -1).limit(50).to_list(length=50)
    return [doc_to_dict(doc) for doc in docs]

@router.get("/audit-logs")
async def get_mo_audit_logs(request: Request):
    _require_mo(request)
    hospital_id = getattr(request.state, "hospital_id", None)
    query = {}
    if hospital_id:
        query["hospitalId"] = hospital_id
    docs = await db.audit_logs.find(query).sort("timestamp", -1).limit(50).to_list(length=50)
    return [doc_to_dict(doc) for doc in docs]
