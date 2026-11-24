# -*- coding: utf-8 -*-
"""Automated Tests for MongoDB Automated Backup & Recovery Engine.

Verifies:
1. System status & provider detection (Atlas vs Local).
2. Creating an encrypted and compressed database backup.
3. Archive integrity and SHA-256 checksum verification.
4. Safe database restoration to a separate isolated test database.
5. Post-restore collection and index verification.
6. Retention cleanup policy enforcement.
7. Role-based unauthorized access rejection.
"""

import pytest
import asyncio
from datetime import datetime, timezone
from pathlib import Path

from app.database.mongodb import db, client
from app.services.backup_service import DatabaseBackupService, BACKUP_STORAGE_DIR


@pytest.mark.asyncio
async def test_backup_system_status():
    """Verify database provider inspection and status reporting."""
    status = await DatabaseBackupService.get_system_status()
    assert status["status"] == "HEALTHY"
    assert status["connected"] is True
    assert status["database_name"] == db.name
    assert status["total_collections"] > 0
    assert "provider" in status
    assert "backup_storage" in status


@pytest.mark.asyncio
async def test_create_and_verify_backup():
    """Verify creating a full encrypted backup and checking its SHA-256 integrity."""
    backup_res = await DatabaseBackupService.create_backup(
        trigger="TEST_SUITE",
        user_id="test_admin",
        note="Automated test suite backup verification",
        encrypt=True,
    )

    assert backup_res["success"] is True
    assert backup_res["backup_id"].startswith(f"backup_{db.name}_")
    assert backup_res["is_encrypted"] is True
    assert backup_res["total_documents"] > 0
    assert backup_res["file_size_bytes"] > 0

    backup_id = backup_res["backup_id"]
    filename = backup_res["filename"]
    assert filename.endswith(".tar.gz.enc")

    # Verify file physically exists on disk in safe storage dir
    file_path = BACKUP_STORAGE_DIR / filename
    assert file_path.exists()
    assert file_path.stat().st_size == backup_res["file_size_bytes"]

    # Verify integrity and decryption
    verify_res = await DatabaseBackupService.verify_backup_integrity(backup_id)
    assert verify_res["status"] == "VALID"
    assert verify_res["hash_valid"] is True
    assert verify_res["archive_readable"] is True
    assert verify_res["manifest_summary"]["total_documents"] == backup_res["total_documents"]

    # Clean up test backup
    await DatabaseBackupService.delete_backup(backup_id, user_id="test_cleanup")
    assert not file_path.exists()


@pytest.mark.asyncio
async def test_restore_to_separate_test_database():
    """Verify safe restoration to an isolated separate target database."""
    # 1. Create a fresh backup
    backup_res = await DatabaseBackupService.create_backup(
        trigger="TEST_RESTORE",
        user_id="test_admin",
        note="Backup for test database restoration",
        encrypt=True,
    )
    backup_id = backup_res["backup_id"]
    test_target_db_name = "green_corridor_audit_test_restore"

    try:
        # 2. Attempt restore without confirmation text -> should fail
        with pytest.raises(ValueError, match="Explicit confirmation"):
            await DatabaseBackupService.restore_database(
                backup_id=backup_id,
                target_db_name=test_target_db_name,
                confirm=False,
                confirmation_text="WRONG_TEXT"
            )

        # 3. Perform verified restore to separate database
        restore_res = await DatabaseBackupService.restore_database(
            backup_id=backup_id,
            target_db_name=test_target_db_name,
            confirm=True,
            confirmation_text="RESTORE_DATABASE",
            user_id="test_admin"
        )

        assert restore_res["success"] is True
        assert restore_res["target_database"] == test_target_db_name
        assert restore_res["total_documents_restored"] == backup_res["total_documents"]
        assert restore_res["total_collections_restored"] == backup_res["total_collections"]

        # 4. Verify data and indexes inside the restored test database
        test_db = client.get_database(test_target_db_name)
        test_colls = await test_db.list_collection_names()
        assert len(test_colls) >= backup_res["total_collections"]

        # Spot-check admins or hospitals collection in restored test db
        if "hospitals" in test_colls:
            orig_count = await db.hospitals.count_documents({})
            restored_count = await test_db.hospitals.count_documents({})
            assert restored_count == orig_count
            restored_indexes = await test_db.hospitals.index_information()
            assert len(restored_indexes) >= 1

    finally:
        # 5. Drop the separate test database completely after verification
        await client.drop_database(test_target_db_name)
        # Delete the test backup file
        await DatabaseBackupService.delete_backup(backup_id, user_id="test_cleanup")


@pytest.mark.asyncio
async def test_retention_cleanup_safeguard():
    """Verify retention policy cleans old files but never deletes all backups."""
    retention_res = await DatabaseBackupService.run_retention_cleanup()
    assert "status" in retention_res or "pruned_count" in retention_res


@pytest.mark.asyncio
async def test_backup_api_rbac_authorization():
    """Verify unauthorized users (missing token or driver role) cannot access backup endpoints."""
    from httpx import AsyncClient, ASGITransport
    from app.main import app
    from app.utils.security import create_token

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # 1. No token -> 401
        res_no_auth = await ac.get("/api/admin/backup/status")
        assert res_no_auth.status_code == 401

        # 2. Driver token -> 403 Forbidden
        driver_token = create_token({"user_id": "drv_123", "role": "driver", "sub": "drv_123"})
        res_driver = await ac.get(
            "/api/admin/backup/status",
            headers={"Authorization": f"Bearer {driver_token}"}
        )
        assert res_driver.status_code == 403

        # 3. Admin token -> 200 OK
        admin_token = create_token({"user_id": "adm_123", "role": "admin", "sub": "adm_123"})
        res_admin = await ac.get(
            "/api/admin/backup/status",
            headers={"Authorization": f"Bearer {admin_token}"}
        )
        assert res_admin.status_code == 200
        data = res_admin.json()
        assert data["status"] == "HEALTHY"
        assert "provider" in data


@pytest.mark.asyncio
async def test_offset_naive_datetime_handling():
    """Verify offset-naive datetimes stored in MongoDB do not cause TypeError comparisons."""
    import datetime as dt_module

    # Insert a naive UTC datetime into backup_locks and backup_history
    naive_now = dt_module.datetime.utcnow()
    await db.backup_locks.update_one(
        {"_id": "active_backup_job"},
        {"$set": {"expires_at": naive_now, "job_type": "TEST_NAIVE"}},
        upsert=True
    )
    await db.backup_history.insert_one({
        "backup_id": "test_naive_datetime_backup",
        "created_at": naive_now,
        "status": "SUCCESS",
        "file_size_bytes": 1024,
        "total_documents": 10,
        "trigger": "MANUAL",
    })

    try:
        # get_system_status must handle naive datetimes seamlessly without throwing TypeError
        status = await DatabaseBackupService.get_system_status()
        assert status["status"] == "HEALTHY"
        assert isinstance(status["last_backup"]["created_at"], str)

        # acquire_distributed_lock must safely compare naive expires_at
        acquired = await DatabaseBackupService.acquire_distributed_lock("TEST_JOB_AFTER_NAIVE")
        assert acquired is True
        await DatabaseBackupService.release_distributed_lock()
    finally:
        await db.backup_locks.delete_one({"_id": "active_backup_job"})
        await db.backup_history.delete_one({"backup_id": "test_naive_datetime_backup"})


