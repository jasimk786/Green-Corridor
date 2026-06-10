from fastapi import APIRouter, HTTPException, status, Response
from app.auth.auth_service import signup_driver, login
from app.models.schemas import DriverSignup, LoginSchema

router = APIRouter(prefix="/api/auth")


@router.post("/signup-driver")
async def signup_driver_endpoint(payload: DriverSignup):
    try:
        res = await signup_driver(payload)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return {"message": "Driver registered. Waiting for approval", "id": res["id"]}


@router.post("/login")
async def login_endpoint(payload: LoginSchema, response: Response):
    res = await login(payload.dict())
    if res is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    if res == "NOT_APPROVED":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Driver not approved")
    
    # Set token as secure HttpOnly cookie for ngrok/HTTPS
    response.set_cookie(
        key="token",
        value=res["token"],
        httponly=True,
        secure=True,
        samesite="none",
        max_age=86400  # 24 hours
    )
    return res


@router.post("/logout")
async def logout_endpoint(response: Response):
    response.delete_cookie(
        key="token",
        httponly=True,
        secure=True,
        samesite="none"
    )
    return {"message": "Logged out successfully"}
