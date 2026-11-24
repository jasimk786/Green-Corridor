from passlib.context import CryptContext
from jose import jwt, JWTError
from datetime import datetime, timedelta
from typing import Optional, Dict, Any
import os
import secrets

APP_ENV = os.getenv("APP_ENV", os.getenv("ENVIRONMENT", "development")).lower()
_raw_secret = os.getenv("SECRET_KEY") or os.getenv("JWT_SECRET")

if APP_ENV == "production":
    if not _raw_secret or _raw_secret in ("your-super-secret-key-change-in-production", "secret", "change-me", "default-insecure-key"):
        raise RuntimeError("FATAL SECURITY MISCONFIGURATION: JWT_SECRET must be explicitly set to a strong secret in production!")
    SECRET_KEY = _raw_secret
else:
    SECRET_KEY = _raw_secret or "dev-secret-key-green-corridor-local"

ALGORITHM = os.getenv("ALGORITHM", "HS256")

pwd_context = CryptContext(schemes=["pbkdf2_sha256"], deprecated="auto")


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    return pwd_context.verify(password, hashed)


def create_token(data: dict, expires_hours: int = 8) -> str:
    expire = datetime.utcnow() + timedelta(hours=expires_hours)
    payload = data.copy()
    payload.update({"exp": expire})
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def decode_jwt_token(token: str) -> Optional[Dict[str, Any]]:
    """
    Decode and validate a JWT token.
    
    Returns the payload if valid, None if invalid or expired.
    """
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        return payload
    except JWTError:
        return None
