from datetime import datetime, timezone

import anyio
import jwt
from jwt import PyJWKClient
from fastapi import HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import User

_jwks_client: PyJWKClient | None = None


def _client() -> PyJWKClient:
    global _jwks_client
    if _jwks_client is None:
        _jwks_client = PyJWKClient(settings.keycloak_jwks_url, cache_keys=True, lifespan=3600)
    return _jwks_client


async def verify_keycloak_token(token: str) -> dict:
    try:
        signing_key = await anyio.to_thread.run_sync(_client().get_signing_key_from_jwt, token)
        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            issuer=settings.keycloak_issuer,
            options={"verify_aud": False},
        )
    except Exception as exc:
        raise HTTPException(status_code=401, detail=f"Invalid token: {exc}")

    if payload.get("azp") != settings.keycloak_client_id:
        raise HTTPException(status_code=401, detail="Token issued for another client")
    return payload


async def resolve_user(db: AsyncSession, email: str, auth_time: int | None) -> User:
    """Находит/создаёт пользователя и проверяет активность и отзыв сессии."""
    email = email.strip().lower()
    user = (await db.execute(select(User).where(User.google_email == email))).scalar_one_or_none()

    if user is None:
        user = User(
            google_email=email,
            full_name=email.split("@")[0].replace(".", " ").title(),
            role="admin" if email in settings.initial_admin_emails_list else "user",
            token_version=0,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)

    if not user.is_active:
        raise HTTPException(status_code=403, detail="User is deactivated")

    if user.sessions_invalid_before and auth_time:
        issued = datetime.fromtimestamp(auth_time, tz=timezone.utc)
        if issued < user.sessions_invalid_before:
            raise HTTPException(status_code=401, detail="Token revoked")

    return user


async def get_current_user_from_keycloak(request: Request, db: AsyncSession) -> User:
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing token")

    payload = await verify_keycloak_token(auth_header.split(" ", 1)[1])
    email = payload.get("email")
    if not email:
        raise HTTPException(status_code=401, detail="Email not in token")

    user = await resolve_user(db, email, payload.get("auth_time"))

    name = payload.get("name")
    if name and user.full_name != name:
        user.full_name = name
        await db.commit()

    return user