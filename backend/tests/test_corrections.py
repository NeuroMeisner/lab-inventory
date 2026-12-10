from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select

from app.models import AuditLog, Nomenclature, Package, Transaction
from helpers import login


async def _pkg(dbs, mode="by_measure", code="20000000088801"):
    nom = Nomenclature(
        name="Correction test", unit="mL", category="Reagents",
        tracking_mode=mode, nomenclature_code=code, min_stock=0,
    )
    dbs.add(nom)
    await dbs.flush()
    pkg = Package(
        nomenclature_id=nom.id, nominal_amount=Decimal("100"), current_amount=Decimal("100"),
        zone="in_use", location="L002-T01-00", placement_status="placed",
        opened_at=datetime.now(timezone.utc), datamatrix_code=f"(01){code}(21)000888",
    )
    dbs.add(pkg)
    await dbs.commit()
    return pkg


async def test_admin_correction_appends_journal_and_audit(client, dbs):
    pkg = await _pkg(dbs)
    headers = await login(client, "admin@lab.test")
    r = await client.post(
        f"/api/v1/packages/{pkg.id}/correction",
        json={"new_amount": "80", "reason": "Inventory discrepancy found"},
        headers=headers,
    )
    assert r.status_code == 200
    await dbs.refresh(pkg)
    assert pkg.current_amount == Decimal("80")

    txs = (await dbs.execute(
        select(Transaction).where(Transaction.package_id == pkg.id, Transaction.type == "correction")
    )).scalars().all()
    assert len(txs) == 1
    assert txs[0].amount == Decimal("-20")

    audits = (await dbs.execute(
        select(AuditLog).where(AuditLog.entity_type == "package", AuditLog.entity_id == pkg.id)
    )).scalars().all()
    assert any(a.reason == "Inventory discrepancy found" for a in audits)


async def test_correction_requires_admin(client, dbs):
    pkg = await _pkg(dbs, code="20000000088802")
    headers = await login(client, "user@lab.test")
    r = await client.post(
        f"/api/v1/packages/{pkg.id}/correction",
        json={"new_amount": "80", "reason": "trying as user"},
        headers=headers,
    )
    assert r.status_code == 403


async def test_correction_requires_reason(client, dbs):
    pkg = await _pkg(dbs, code="20000000088803")
    headers = await login(client, "admin@lab.test")
    r = await client.post(
        f"/api/v1/packages/{pkg.id}/correction",
        json={"new_amount": "80", "reason": "ab"},
        headers=headers,
    )
    assert r.status_code == 422


async def test_correction_negative_rejected(client, dbs):
    pkg = await _pkg(dbs, code="20000000088804")
    headers = await login(client, "admin@lab.test")
    r = await client.post(
        f"/api/v1/packages/{pkg.id}/correction",
        json={"new_amount": "-1", "reason": "negative attempt"},
        headers=headers,
    )
    assert r.status_code == 400


async def test_correction_per_unit_must_be_integer(client, dbs):
    pkg = await _pkg(dbs, mode="per_unit", code="20000000088805")
    headers = await login(client, "admin@lab.test")
    r = await client.post(
        f"/api/v1/packages/{pkg.id}/correction",
        json={"new_amount": "1.5", "reason": "fractional attempt"},
        headers=headers,
    )
    assert r.status_code == 400