import pytest
from unittest.mock import AsyncMock, MagicMock
from bson import ObjectId
from app.auth.auth_service import get_user_by_id

# Mock db
import app.auth.auth_service as auth_service
mock_db = MagicMock()
mock_db.users = AsyncMock()
mock_db.admins = AsyncMock()
auth_service.db = mock_db
auth_service.USER_COLLECTIONS = ["admins", "users"]

@pytest.mark.asyncio
async def test_get_user_by_id_found_in_users():
    test_id = str(ObjectId())
    mock_user = {"_id": ObjectId(test_id), "email": "test@example.com"}
    
    mock_db.users.find_one.return_value = mock_user
    mock_db.admins.find_one.return_value = None
    
    user = await get_user_by_id(test_id)
    assert user == mock_user
    mock_db.users.find_one.assert_called_once()
    mock_db.admins.find_one.assert_not_called()

@pytest.mark.asyncio
async def test_get_user_by_id_found_in_admins():
    test_id = str(ObjectId())
    mock_admin = {"_id": ObjectId(test_id), "email": "admin@example.com"}
    
    mock_db.users.find_one.return_value = None
    mock_db.admins.find_one.return_value = mock_admin
    
    user = await get_user_by_id(test_id)
    assert user == mock_admin
    assert mock_db.admins.find_one.called
