"""Авторизация через Keycloak: профиль, отсутствие токена, роль из INITIAL_ADMIN_EMAILS."""
from helpers import login


async def test_me_returns_profile(client):
    headers = await login(client, "user@lab.test")
    r = await client.get("/api/v1/auth/me", headers=headers)
    assert r.status_code == 200
    body = r.json()
    assert body["email"] == "user@lab.test"
    assert body["role"] == "user"
    assert body["is_active"] is True


async def test_admin_role_from_env(client):
    headers = await login(client, "admin@lab.test")
    r = await client.get("/api/v1/auth/me", headers=headers)
    assert r.status_code == 200
    assert r.json()["role"] == "admin"


async def test_access_without_token(client):
    r = await client.get("/api/v1/auth/me")
    assert r.status_code == 401


async def test_auth_me_and_users_me_are_consistent(client):
    headers = await login(client, "consistent@lab.test")
    a = (await client.get("/api/v1/auth/me", headers=headers)).json()
    b = (await client.get("/api/v1/users/me", headers=headers)).json()
    assert a["id"] == b["id"]
    assert a["role"] == b["role"]


async def test_unknown_email_gets_user_role(client):
    headers = await login(client, "stranger@lab.test")
    r = await client.get("/api/v1/auth/me", headers=headers)
    assert r.status_code == 200
    assert r.json()["role"] == "user"