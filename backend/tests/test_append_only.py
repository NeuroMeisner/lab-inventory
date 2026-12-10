"""Шаг 4: роль lab_app не может менять/удалять строки журнала, но может читать и добавлять."""
import os
from datetime import datetime, timezone
from decimal import Decimal
from urllib.parse import urlsplit, urlunsplit

import pytest
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.ext.asyncio import create_async_engine

from app.models import Nomenclature, Package, Transaction


def _app_url() -> str:
    base = os.environ.get("DATABASE_URL", "postgresql+asyncpg://lab:lab@db:5432/lab_test")
    p = urlsplit(base)
    pw = os.environ.get("APP_DB_PASSWORD", "lab-app-pilot")
    return urlunsplit(p._replace(netloc=f"lab_app:{pw}@{p.hostname}:{p.port or 5432}"))


async def _seed(dbs):
    nom = Nomenclature(
        name="Append-only test", unit="mL", category="Reagents",
        tracking_mode="by_measure", nomenclature_code="20000000077701", min_stock=0,
    )
    dbs.add(nom)
    await dbs.flush()
    pkg = Package(
        nomenclature_id=nom.id, nominal_amount=Decimal("10"), current_amount=Decimal("10"),
        zone="in_use", location="L002-T01-00", placement_status="placed",
        opened_at=datetime.now(timezone.utc), datamatrix_code="(01)20000000077701(21)000777",
    )
    dbs.add(pkg)
    await dbs.flush()
    tx = Transaction(package_id=pkg.id, type="write_off", amount=Decimal("1"))
    dbs.add(tx)
    await dbs.commit()
    return pkg, tx


async def test_lab_app_cannot_update_or_delete_journal(dbs):
    pkg, tx = await _seed(dbs)
    engine = create_async_engine(_app_url())
    try:
        with pytest.raises(ProgrammingError):
            async with engine.begin() as conn:
                await conn.execute(text("UPDATE transactions SET comment='hack' WHERE id=:i"), {"i": tx.id})
        with pytest.raises(ProgrammingError):
            async with engine.begin() as conn:
                await conn.execute(text("DELETE FROM transactions WHERE id=:i"), {"i": tx.id})
        with pytest.raises(ProgrammingError):
            async with engine.begin() as conn:
                await conn.execute(text("UPDATE audit_log SET reason='hack'"))
        with pytest.raises(ProgrammingError):
            async with engine.begin() as conn:
                await conn.execute(text("DELETE FROM audit_log"))
    finally:
        await engine.dispose()


async def test_lab_app_can_insert_journal_and_update_packages(dbs):
    pkg, tx = await _seed(dbs)
    engine = create_async_engine(_app_url())
    try:
        async with engine.begin() as conn:
            await conn.execute(
                text("INSERT INTO transactions (package_id, type, amount) VALUES (:p, 'write_off', 1)"),
                {"p": pkg.id},
            )
        async with engine.begin() as conn:
            await conn.execute(
                text("UPDATE packages SET location='L002-T01-01' WHERE id=:p"), {"p": pkg.id}
            )
        async with engine.begin() as conn:
            row = (await conn.execute(text("SELECT count(*) FROM transactions WHERE package_id=:p"), {"p": pkg.id})).scalar()
            assert row >= 2
    finally:
        await engine.dispose()