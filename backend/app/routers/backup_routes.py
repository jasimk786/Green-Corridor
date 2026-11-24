# -*- coding: utf-8 -*-
"""PulseCorridorEx - Administrative Database Backup & Recovery Router.

Guarded endpoints for:
- Database provider and connectivity inspection.
- Triggering manual on-demand backups.
- Downloading encrypted or standard archive backups.
- Safe database restoration with confirmation and pre-restore snapshots.
- Deleting old backups and integrity verification.
"""

from fastapi import APIRouter, Request, HTTPException, status, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any
import logging

from app.services.backup_service import DatabaseBackupService
from app.users.user_routes import _require_admin

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/admin/backup", tags=["Database Backup & Disaster Recovery"])


class CreateBackupRequest(BaseModel):
    note: Optional[str] = Field(default="", max_length=200, description="Optional administrative note")
    encrypt: bool = Field(default=True, description="Whether to encrypt archive with AES/Fernet")


class RestoreDatabaseRequest(BaseModel):
    backup_id: str = Field(..., description="ID of the backup archive to restore")
    target_database: Optional[str] = Field(default=None, description="Optional target database (defaults to active db)")
    confirm: bool = Field(..., description="Explicit boolean confirmation")
    confirmation_text: str = Field(..., description="Must exactly match 'RESTORE_DATABASE'")


@router.get("/status", summary="Get database health and backup system status")
async def get_backup_status(request: Request):
    _require_admin(request)
    try:
        return await DatabaseBackupService.get_system_status()
    except Exception as e:
        logger.error("Failed to fetch backup status: %s", e)
        raise HTTPException(status_code=500, detail=f"Failed to inspect database status: {str(e)}")


@router.get("/history", summary="List historical database backups")
async def list_backups(request: Request):
    _require_admin(request)
    try:
        return await DatabaseBackupService.list_backups()
    except Exception as e:
        logger.error("Failed to list backups: %s", e)
        raise HTTPException(status_code=500, detail=f"Failed to query backup history: {str(e)}")


@router.post("/create", summary="Trigger an on-demand database backup")
async def create_backup(payload: CreateBackupRequest, request: Request):
    _require_admin(request)
    user_id = getattr(request.state, "user_id", "admin")
    try:
        result = await DatabaseBackupService.create_backup(
            trigger="MANUAL",
            user_id=user_id,
            note=payload.note or "",
            encrypt=payload.encrypt
        )
        return {
            "status": "success",
            "message": "Database backup completed and verified successfully.",
            "backup": result,
        }
    except RuntimeError as r_err:
        raise HTTPException(status_code=409, detail=str(r_err))
    except Exception as e:
        logger.error("Admin manual backup failed: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=f"Backup generation failed: {str(e)}")


@router.post("/verify/{backup_id}", summary="Verify backup file hash and archive readability")
async def verify_backup(backup_id: str, request: Request):
    _require_admin(request)
    try:
        result = await DatabaseBackupService.verify_backup_integrity(backup_id)
        return {
            "status": "success",
            "verification": result,
        }
    except FileNotFoundError as fnf:
        raise HTTPException(status_code=404, detail=str(fnf))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Verification failed: {str(e)}")


@router.get("/download/{backup_id}", summary="Securely download backup archive")
async def download_backup(backup_id: str, request: Request):
    _require_admin(request)
    from app.database.mongodb import db
    record = await db.backup_history.find_one({"backup_id": backup_id})
    if not record or not record.get("filename"):
        raise HTTPException(status_code=404, detail="Backup record not found.")

    try:
        file_path = DatabaseBackupService.get_backup_file_path(record["filename"])
        media_type = "application/octet-stream" if record.get("is_encrypted") else "application/gzip"
        return FileResponse(
            path=str(file_path),
            filename=record["filename"],
            media_type=media_type,
            headers={
                "Cache-Control": "no-store, no-cache, must-revalidate",
                "X-Content-Type-Options": "nosniff",
            }
        )
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Backup file not found on disk.")
    except ValueError as ve:
        raise HTTPException(status_code=403, detail=str(ve))


@router.post("/restore", summary="Safely restore database from a verified backup")
async def restore_database(payload: RestoreDatabaseRequest, request: Request):
    _require_admin(request)
    user_id = getattr(request.state, "user_id", "admin")
    try:
        result = await DatabaseBackupService.restore_database(
            backup_id=payload.backup_id,
            target_db_name=payload.target_database,
            confirm=payload.confirm,
            confirmation_text=payload.confirmation_text,
            user_id=user_id
        )
        return {
            "status": "success",
            "message": "Database restoration successfully applied and verified.",
            "report": result,
        }
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except FileNotFoundError as fnf:
        raise HTTPException(status_code=404, detail=str(fnf))
    except RuntimeError as re:
        raise HTTPException(status_code=409, detail=str(re))
    except Exception as e:
        logger.error("Database restore failed: %s", e, exc_info=True)
        raise HTTPException(status_code=500, detail=f"Restoration failed: {str(e)}")


@router.delete("/{backup_id}", summary="Delete a backup archive and purge history")
async def delete_backup(backup_id: str, request: Request):
    _require_admin(request)
    user_id = getattr(request.state, "user_id", "admin")
    try:
        await DatabaseBackupService.delete_backup(backup_id, user_id=user_id)
        return {
            "status": "success",
            "message": f"Backup '{backup_id}' removed successfully.",
        }
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Backup not found.")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete backup: {str(e)}")
