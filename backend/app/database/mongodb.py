from motor.motor_asyncio import AsyncIOMotorClient
import os
from dotenv import load_dotenv

load_dotenv()

MONGO_URL = os.getenv("MONGO_URL") or os.getenv("MONGODB_URL", "mongodb://localhost:27017")

client_kwargs = {}
if "mongodb+srv://" in MONGO_URL or "ssl=true" in MONGO_URL.lower():
    try:
        import certifi
        client_kwargs["tlsCAFile"] = certifi.where()
    except Exception:
        pass
    # Only allow invalid certificates if explicitly requested for insecure local dev/proxy testing
    if os.getenv("ALLOW_INSECURE_TLS", "false").lower() in {"true", "1"}:
        client_kwargs["tlsAllowInvalidCertificates"] = True

client = AsyncIOMotorClient(MONGO_URL, **client_kwargs)
db_name = os.getenv("DATABASE_NAME", "green_corridor")
db = client.get_database(db_name)
