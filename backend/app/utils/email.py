import os
import smtplib
import asyncio
import logging
from pathlib import Path
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from dotenv import load_dotenv

logger = logging.getLogger(__name__)

# Load the backend configuration regardless of the directory used to start uvicorn.
load_dotenv(Path(__file__).resolve().parents[2] / ".env")

SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", SMTP_USER)


def _send_sync(to: str, name: str, username: str, password: str, role: str, ambulance_id: str = None) -> bool:
    msg = MIMEMultipart("alternative")
    msg["Subject"] = "Your Green Corridor Account Credentials"
    msg["From"] = SMTP_FROM
    msg["To"] = to
    
    if role == "driver":
        body = f"""Hello {name},

Your Green Corridor driver account has been created.

  Driver ID    : {username}
  Ambulance ID : {ambulance_id or 'Not assigned'}
  Password     : {password}

Please log in to the driver portal using these credentials.

— Green Corridor System
"""
    else:
        body = f"""Hello {name},

Your Green Corridor account has been created.

  Role     : {role}
  Username : {username}
  Password : {password}

Please log in and keep your credentials secure.

— Green Corridor System
"""
    msg.attach(MIMEText(body, "plain"))
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=20) as server:
        server.ehlo()
        server.starttls()
        server.login(SMTP_USER, SMTP_PASSWORD)
        server.sendmail(SMTP_FROM, to, msg.as_string())
    return True


async def send_credentials_email(to: str, name: str, username: str, password: str, role: str, ambulance_id: str = None) -> bool:
    if not SMTP_USER or not SMTP_PASSWORD or SMTP_PASSWORD.endswith("_here"):
        logger.error("Email not sent: configure SMTP_USER and a real SMTP App Password in backend/.env")
        return False
    try:
        result = await asyncio.to_thread(_send_sync, to, name, username, password, role, ambulance_id)
        logger.info("Credentials email sent to %s", to)
        return result
    except Exception as e:
        logger.error("Failed to send credentials email to %s: %s", to, e)
        return False
