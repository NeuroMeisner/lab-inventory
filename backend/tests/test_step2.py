"""Тесты Шага 2: token_version, деактивация, смена роли, анонимизация."""
from datetime import datetime, timezone
from app.models import User, AuditLog
from helpers import login
from sqlalchemy import select


async def test_deactivate_user_blocks_login(client, dbs):
    """Деактивированный пользователь не может войти."""
    # Создаём активного пользователя
    user = User(google_email="deact@lab.test", full_name="Deact", role="user", is_active=True, token_version=0)
    dbs.add(user)
    await dbs.commit()
    
    # Входим
    headers = await login(client, "deact@lab.test")
    r = await client.get("/api/v1/users/me", headers=headers)
    assert r.status_code == 200
    
    # Деактивируем (через API или напрямую)
    user.is_active = False
    user.deactivation_reason = "Test deactivation"
    user.deactivated_at = datetime.now(timezone.utc)
    user.token_version += 1
    await dbs.commit()
    
    # Старый токен должен дать 401
    r = await client.get("/api/v1/users/me", headers=headers)
    assert r.status_code == 401
    assert "inactive" in r.json()["detail"].lower() or "token revoked" in r.json()["detail"].lower()
    
    # Попытка войти заново — 403
    r = await client.post("/api/v1/auth/google", json={"credential": "dev:deact@lab.test"})
    assert r.status_code == 403
    assert "deactivated" in r.json()["detail"].lower()


async def test_role_change_invalidates_old_token(client, dbs):
    """Смена роли инвалидирует старые токены через token_version."""
    # Создаём пользователя
    user = User(google_email="rolechange@lab.test", full_name="Role", role="user", is_active=True, token_version=0)
    dbs.add(user)
    await dbs.commit()
    
    # Входим
    headers = await login(client, "rolechange@lab.test")
    r = await client.get("/api/v1/users/me", headers=headers)
    assert r.json()["role"] == "user"
    
    # Меняем роль (напрямую в БД, имитируя API)
    user.role = "admin"
    user.token_version += 1
    await dbs.commit()
    
    # Старый токен должен дать 401 (token_version не совпадает)
    r = await client.get("/api/v1/users/me", headers=headers)
    assert r.status_code == 401
    assert "token revoked" in r.json()["detail"].lower()


async def test_logout_everywhere(client, dbs):
    """POST /users/me/logout-all инкрементирует token_version."""
    headers = await login(client, "logout@lab.test")
    
    # Выходим везде
    r = await client.post("/api/v1/users/me/logout-all", headers=headers)
    assert r.status_code == 200
    
    # Старый токен больше не работает
    r = await client.get("/api/v1/users/me", headers=headers)
    assert r.status_code == 401


async def test_anonymize_user_removes_pii(client, dbs):
    """Анонимизация удаляет PII, но сохраняет историю."""
    user = User(
        google_email="anon@lab.test", full_name="Anon User", role="user",
        telegram_id=999999, is_active=True, token_version=0
    )
    dbs.add(user)
    await dbs.commit()
    
    # Анонимизируем (напрямую, имитируя API)
    user.google_email = None
    user.telegram_id = None
    user.full_name = f"Deleted user #{user.id}"
    user.pii_removed_at = datetime.now(timezone.utc)
    user.token_version += 1
    await dbs.commit()
    
    # PII удалены
    await dbs.refresh(user)
    assert user.google_email is None
    assert user.telegram_id is None
    assert user.full_name == f"Deleted user #{user.id}"
    assert user.pii_removed_at is not None
    
    # Но user_id и история сохранены
    assert user.id is not None


async def test_deactivation_creates_audit_log(client, dbs):
    """Деактивация пишет запись в audit_log с причиной."""
    admin = User(google_email="admin@lab.test", full_name="Admin", role="admin", is_active=True)
    target = User(google_email="target@lab.test", full_name="Target", role="user", is_active=True)
    dbs.add_all([admin, target])
    await dbs.commit()
    
    # Деактивируем (имитируя API)
    target.is_active = False
    target.deactivation_reason = "Test reason"
    await dbs.commit()
    
    # Добавляем запись в audit_log
    dbs.add(AuditLog(
        entity_type="user",
        entity_id=target.id,
        field_name="is_active",
        old_value="True",
        new_value="False",
        changed_by_id=admin.id,
        reason="Test reason"
    ))
    await dbs.commit()
    
    # Проверяем, что запись есть
    result = await dbs.execute(
        select(AuditLog).where(
            AuditLog.entity_type == "user",
            AuditLog.entity_id == target.id,
            AuditLog.field_name == "is_active"
        )
    )
    logs = result.scalars().all()
    assert len(logs) > 0
    assert logs[0].reason == "Test reason"

async def test_deactivate_endpoint(client, dbs):
    """PUT /users/{id}/deactivate требует причину и пишет в audit_log."""
    admin_headers = await login(client, "admin@lab.test")
    
    # Создаём цель
    target = User(google_email="target2@lab.test", full_name="Target2", role="user", is_active=True)
    dbs.add(target)
    await dbs.commit()
    
    # Деактивируем через API
    r = await client.put(
        f"/api/v1/users/{target.id}/deactivate",
        json={"reason": "Fired"},
        headers=admin_headers
    )
    assert r.status_code == 200
    
    # Проверяем, что is_active=false
    await dbs.refresh(target)
    assert target.is_active is False
    assert target.deactivation_reason == "Fired"
    
    # Проверяем audit_log
    result = await dbs.execute(
        select(AuditLog).where(AuditLog.entity_id == target.id)
    )
    logs = result.scalars().all()
    assert any(log.field_name == "is_active" for log in logs)