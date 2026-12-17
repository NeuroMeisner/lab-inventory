import os
from urllib.parse import urlsplit, urlunsplit

# Тесты всегда работают под ВЛАДЕЛЬЦЕМ схемы (lab): миграции и TRUNCATE требуют
# DDL-прав, которых у прикладной роли lab_app намеренно нет (Шаг 4).
_base_url = os.environ.get("DATABASE_URL", "postgresql+asyncpg://lab:lab@db:5432/lab")
_parts = urlsplit(_base_url)
os.environ["DATABASE_URL"] = urlunsplit(
    _parts._replace(netloc=f"lab:lab@{_parts.hostname}:{_parts.port or 5432}", path="/lab_test")
)
os.environ["JWT_SECRET"] = "test-jwt-secret"
os.environ["DEV_MODE"] = "false"
os.environ["DEV_MODE_ALLOWED_IPS"] = "127.0.0.1,::1"
os.environ["DEV_MODE_ALLOWED_EMAILS"] = "@lab.test"
os.environ["SCHEDULER_ENABLED"] = "false"
os.environ["INTERNAL_API_SECRET"] = "test-internal-secret"
os.environ["BOT_TOKEN"] = "123456:TEST-BOT-TOKEN"
os.environ["GOOGLE_ADMIN_EMAILS"] = "admin@lab.test"
os.environ["INITIAL_ADMIN_EMAILS"] = "admin@lab.test"
os.environ["TELEGRAM_BOT_WEBHOOK_URL"] = ""

from pathlib import Path

import pytest
import pytest_asyncio
from alembic import command
from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BACKEND_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="session", autouse=True)
def _migrate_db():
    """Накатываем реальные Alembic-миграции на тестовую БД."""
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield


@pytest_asyncio.fixture
async def _engine():
    engine = create_async_engine(os.environ["DATABASE_URL"], pool_pre_ping=True)
    yield engine
    await engine.dispose()


@pytest_asyncio.fixture
async def dbs(_engine):
    factory = async_sessionmaker(_engine, class_=AsyncSession, expire_on_commit=False)
    async with factory() as session:
        yield session


@pytest_asyncio.fixture
async def client(_engine):
    """HTTP-клиент; авторизация подменяется тестовой зависимостью (без Keycloak)."""
    import app.database as db_module
    from fastapi import Depends, HTTPException, Request
    from app.api.deps import get_current_user
    from app.core.auth import resolve_user
    from app.database import get_db

    factory = async_sessionmaker(_engine, class_=AsyncSession, expire_on_commit=False)
    old_engine, old_factory = db_module.engine, db_module.SessionLocal
    db_module.engine = _engine
    db_module.SessionLocal = factory
    try:
        from app.main import create_app

        fastapi_app = create_app()

        async def _test_user(request: Request, db: AsyncSession = Depends(get_db)):
            email = request.headers.get("X-Test-Email")
            if not email:
                raise HTTPException(status_code=401, detail="Missing token")
            at = request.headers.get("X-Test-Auth-Time")
            return await resolve_user(db, email, int(at) if at else None)

        fastapi_app.dependency_overrides[get_current_user] = _test_user

        async with AsyncClient(transport=ASGITransport(app=fastapi_app), base_url="http://testserver") as c:
            yield c
    finally:
        db_module.engine, db_module.SessionLocal = old_engine, old_factory


@pytest_asyncio.fixture(autouse=True)
async def _clean_db(_engine):
    yield
    async with _engine.begin() as conn:
        await conn.execute(text(
            "TRUNCATE transactions, packages, nomenclature, purchase_orders, "
            "users, grants, audit_log, account_link_codes, link_attempts, locations, "
            "inventory_lines, inventory_sessions, document_views, document_revisions, documents "
            "RESTART IDENTITY CASCADE"
        ))

@pytest.fixture(autouse=True)
def _library_test_storage(monkeypatch):
    """Тесты пишут во временный каталог, а не в примонтированный том.

    В проде LIBRARY_REQUIRE_MOUNT=true защищает от записи внутрь контейнера;
    в тестах этой защиты быть не должно, иначе все загрузки дают 409.
    """
    from app.config import settings
    monkeypatch.setattr(settings, "library_require_mount", False)
    monkeypatch.setattr(settings, "library_use_accel", False)