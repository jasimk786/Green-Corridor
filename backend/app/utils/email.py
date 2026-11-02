import os
import smtplib
import asyncio
import logging
from pathlib import Path
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from dotenv import load_dotenv

logger = logging.getLogger(__name__)

# Load configuration from backend/.env
load_dotenv(Path(__file__).resolve().parents[2] / ".env")

SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "").strip()
# Remove any accidental spaces in app passwords (e.g. 'abcd efgh ijkl mnop')
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "").replace(" ", "").strip()
SMTP_FROM = os.getenv("SMTP_FROM", "").strip() or SMTP_USER


def _send_sync(to: str, name: str, username: str, password: str, role: str, ambulance_id: str = None) -> bool:
    clean_user = (os.getenv("SMTP_USER") or SMTP_USER or "").strip()
    clean_pwd = (os.getenv("SMTP_PASSWORD") or SMTP_PASSWORD or "").replace(" ", "").strip()
    clean_host = (os.getenv("SMTP_HOST") or SMTP_HOST or "smtp.gmail.com").strip()
    try:
        clean_port = int(os.getenv("SMTP_PORT") or SMTP_PORT or 587)
    except Exception:
        clean_port = 587
    clean_from = (os.getenv("SMTP_FROM") or SMTP_FROM or clean_user).strip() or clean_user

    clean_target = (to or "").strip()

    if not clean_target or "@" not in clean_target:
        logger.warning("Invalid destination email address: %s", to)
        return False

    if not clean_user or not clean_pwd or clean_pwd.endswith("_here"):
        logger.warning("SMTP credentials not configured. Skipping email to %s", clean_target)
        return False

    display_role = role.replace("-", " ").title()

    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"Green Corridor Credentials - {name} ({display_role})"
    msg["From"] = f"Green Corridor System <{clean_from}>"
    msg["To"] = clean_target

    extra_field = f"\n  Ambulance ID : {ambulance_id}" if ambulance_id else ""

    text_body = f"""Hello {name},

Your Green Corridor account has been approved and activated.

Access Details:
------------------------------------------
Portal URL : https://green-corridor-dip.vercel.app/login
Role       : {display_role}
Username   : {username}
Password   : {password}{extra_field}
------------------------------------------

Please sign in and keep your credentials confidential.

— Green Corridor Emergency Systems
Every Second Matters. Every Life Counts.
"""

    html_body = f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Green Corridor Credentials</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b1120; margin: 0; padding: 24px; color: #e2e8f0;">
  <div style="max-width: 580px; margin: 0 auto; background-color: #0f172a; border: 1px solid #1e293b; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
    <div style="background: linear-gradient(135deg, #065f46 0%, #1e3a8a 100%); padding: 28px 24px; text-align: center;">
      <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: 2px;">GREEN CORRIDOR</h1>
      <p style="color: #6ee7b7; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 2px; margin: 6px 0 0 0;">Smart Ambulance Traffic Management System</p>
    </div>
    <div style="padding: 28px 24px;">
      <p style="font-size: 16px; color: #f8fafc; margin-top: 0;">Hello <strong style="color: #38bdf8;">{name}</strong>,</p>
      <p style="font-size: 14px; color: #94a3b8; line-height: 1.6;">Your credentials for the <strong>Green Corridor Emergency Response Network</strong> have been generated.</p>
      
      <div style="background-color: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 18px; margin: 20px 0; font-family: monospace; font-size: 14px;">
        <p style="margin: 6px 0; color: #94a3b8;"><strong style="color: #cbd5e1;">Portal URL:</strong> <a href="https://green-corridor-dip.vercel.app/login" style="color: #38bdf8; text-decoration: none;">green-corridor-dip.vercel.app/login</a></p>
        <p style="margin: 6px 0; color: #94a3b8;"><strong style="color: #cbd5e1;">Designated Role:</strong> <span style="color: #10b981; font-weight: bold;">{display_role}</span></p>
        <p style="margin: 6px 0; color: #94a3b8;"><strong style="color: #cbd5e1;">Username:</strong> <span style="color: #ffffff; font-weight: bold; background: #0f172a; padding: 2px 8px; border-radius: 4px;">{username}</span></p>
        <p style="margin: 6px 0; color: #94a3b8;"><strong style="color: #cbd5e1;">Temporary Password:</strong> <span style="color: #fbbf24; font-weight: bold; background: #0f172a; padding: 2px 8px; border-radius: 4px;">{password}</span></p>
        {f'<p style="margin: 6px 0; color: #94a3b8;"><strong style="color: #cbd5e1;">Ambulance:</strong> <span style="color: #f87171; font-weight: bold;">{ambulance_id}</span></p>' if ambulance_id else ''}
      </div>

      <div style="text-align: center; margin: 24px 0;">
        <a href="https://green-corridor-dip.vercel.app/login" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 700; font-size: 14px; box-shadow: 0 4px 12px rgba(37,99,235,0.4);">
          Sign In to Portal &rarr;
        </a>
      </div>

      <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin-bottom: 0;">
        Please change your password upon initial sign-in. Do not share your login credentials with unauthorized personnel.
      </p>
    </div>
    <div style="background-color: #0b1120; border-top: 1px solid #1e293b; padding: 16px; text-align: center;">
      <p style="font-size: 11px; color: #64748b; margin: 0;">
        © 2026 Green Corridor Emergency Systems &bull; Every Second Matters. Every Life Counts.
      </p>
    </div>
  </div>
</body>
</html>
"""

    msg.attach(MIMEText(text_body, "plain"))
    msg.attach(MIMEText(html_body, "html"))

    try:
        if clean_port == 465:
            with smtplib.SMTP_SSL(clean_host, clean_port, timeout=20) as server:
                server.login(clean_user, clean_pwd)
                server.sendmail(clean_from, [clean_target], msg.as_string())
        else:
            with smtplib.SMTP(clean_host, clean_port, timeout=20) as server:
                server.ehlo()
                server.starttls()
                server.login(clean_user, clean_pwd)
                server.sendmail(clean_from, [clean_target], msg.as_string())
        logger.info("Successfully delivered credentials email to %s", clean_target)
        return True
    except Exception as e:
        logger.error("SMTP error sending email to %s: %s", clean_target, e)
        return False


async def send_credentials_email(to: str, name: str, username: str, password: str, role: str, ambulance_id: str = None) -> bool:
    clean_user = (os.getenv("SMTP_USER") or SMTP_USER or "").strip()
    clean_pwd = (os.getenv("SMTP_PASSWORD") or SMTP_PASSWORD or "").replace(" ", "").strip()
    if not clean_user or not clean_pwd or clean_pwd.endswith("_here"):
        logger.error("Email not sent: SMTP_USER or SMTP_PASSWORD is not configured.")
        return False
    try:
        result = await asyncio.to_thread(_send_sync, to, name, username, password, role, ambulance_id)
        return result
    except Exception as e:
        logger.error("Failed to send credentials email to %s: %s", to, e)
        return False


def _send_removal_sync(to: str, name: str, username: str, role: str, reason: str, removed_by: str = "System Administrator") -> bool:
    clean_user = (os.getenv("SMTP_USER") or SMTP_USER or "").strip()
    clean_pwd = (os.getenv("SMTP_PASSWORD") or SMTP_PASSWORD or "").replace(" ", "").strip()
    clean_host = (os.getenv("SMTP_HOST") or SMTP_HOST or "smtp.gmail.com").strip()
    try:
        clean_port = int(os.getenv("SMTP_PORT") or SMTP_PORT or 587)
    except Exception:
        clean_port = 587
    clean_from = (os.getenv("SMTP_FROM") or SMTP_FROM or clean_user).strip() or clean_user

    clean_target = (to or "").strip()

    if not clean_target or "@" not in clean_target:
        logger.warning("Invalid destination email address for removal notice: %s", to)
        return False

    if not clean_user or not clean_pwd or clean_pwd.endswith("_here"):
        logger.warning("SMTP credentials not configured. Skipping removal email to %s", clean_target)
        return False

    display_role = role.replace("-", " ").title()

    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"Green Corridor - Account Access Revoked ({name})"
    msg["From"] = f"Green Corridor System <{clean_from}>"
    msg["To"] = clean_target

    text_body = f"""Hello {name},

This is to inform you that your Green Corridor account has been deactivated.

Account Details:
------------------------------------------
Username   : {username}
Role       : {display_role}
Action     : Account Removed
Reason     : {reason}
Removed By : {removed_by}
------------------------------------------

Your login credentials have been revoked and you will no longer be able to access the Green Corridor portal.

If you believe this was done in error, please contact your TMC Supervisor or System Administrator immediately.

— Green Corridor Emergency Systems
Every Second Matters. Every Life Counts.
"""

    html_body = f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Green Corridor - Account Removed</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b1120; margin: 0; padding: 24px; color: #e2e8f0;">
  <div style="max-width: 580px; margin: 0 auto; background-color: #0f172a; border: 1px solid #1e293b; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
    <div style="background: linear-gradient(135deg, #7f1d1d 0%, #991b1b 50%, #1e3a8a 100%); padding: 28px 24px; text-align: center;">
      <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: 2px;">GREEN CORRIDOR</h1>
      <p style="color: #fca5a5; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 2px; margin: 6px 0 0 0;">Account Access Revoked</p>
    </div>
    <div style="padding: 28px 24px;">
      <p style="font-size: 16px; color: #f8fafc; margin-top: 0;">Hello <strong style="color: #38bdf8;">{name}</strong>,</p>
      <p style="font-size: 14px; color: #94a3b8; line-height: 1.6;">Your access to the <strong>Green Corridor Emergency Response Network</strong> has been <span style="color: #f87171; font-weight: bold;">revoked</span>.</p>

      <div style="background-color: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 18px; margin: 20px 0; font-family: monospace; font-size: 14px;">
        <p style="margin: 6px 0; color: #94a3b8;"><strong style="color: #cbd5e1;">Username:</strong> <span style="color: #ffffff; font-weight: bold;">{username}</span></p>
        <p style="margin: 6px 0; color: #94a3b8;"><strong style="color: #cbd5e1;">Role:</strong> <span style="color: #94a3b8;">{display_role}</span></p>
        <p style="margin: 6px 0; color: #94a3b8;"><strong style="color: #cbd5e1;">Action:</strong> <span style="color: #f87171; font-weight: bold;">Account Removed</span></p>
      </div>

      <div style="background-color: #451a1a; border: 1px solid #7f1d1d; border-radius: 8px; padding: 16px; margin: 20px 0;">
        <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: #fca5a5;">Reason for Removal</p>
        <p style="margin: 0; font-size: 14px; color: #fecaca; line-height: 1.5;">{reason}</p>
      </div>

      <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin-bottom: 0;">
        If you believe this action was taken in error, please contact your TMC Supervisor or System Administrator immediately.
      </p>
    </div>
    <div style="background-color: #0b1120; border-top: 1px solid #1e293b; padding: 16px; text-align: center;">
      <p style="font-size: 11px; color: #64748b; margin: 0;">
        &copy; 2026 Green Corridor Emergency Systems &bull; Every Second Matters. Every Life Counts.
      </p>
    </div>
  </div>
</body>
</html>
"""

    msg.attach(MIMEText(text_body, "plain"))
    msg.attach(MIMEText(html_body, "html"))

    try:
        if clean_port == 465:
            with smtplib.SMTP_SSL(clean_host, clean_port, timeout=20) as server:
                server.login(clean_user, clean_pwd)
                server.sendmail(clean_from, [clean_target], msg.as_string())
        else:
            with smtplib.SMTP(clean_host, clean_port, timeout=20) as server:
                server.ehlo()
                server.starttls()
                server.login(clean_user, clean_pwd)
                server.sendmail(clean_from, [clean_target], msg.as_string())
        logger.info("Successfully delivered removal notification email to %s", clean_target)
        return True
    except Exception as e:
        logger.error("SMTP error sending removal email to %s: %s", clean_target, e)
        return False


async def send_removal_email(to: str, name: str, username: str, role: str, reason: str, removed_by: str = "System Administrator") -> bool:
    clean_user = (os.getenv("SMTP_USER") or SMTP_USER or "").strip()
    clean_pwd = (os.getenv("SMTP_PASSWORD") or SMTP_PASSWORD or "").replace(" ", "").strip()
    if not clean_user or not clean_pwd or clean_pwd.endswith("_here"):
        logger.error("Removal email not sent: SMTP_USER or SMTP_PASSWORD is not configured.")
        return False
    try:
        result = await asyncio.to_thread(_send_removal_sync, to, name, username, role, reason, removed_by)
        return result
    except Exception as e:
        logger.error("Failed to send removal email to %s: %s", to, e)
        return False
