import random
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select

from app.models import Nomenclature, Package, Transaction
from helpers import login


def _nom_code():
    return f"2000{random.randint(0, 9_999_999_999):010d}"


async def _opened_package(dbs):
    nom = Nomenclature(
        name=f"Idem reagent {random.randint(1, 10**6)}",
        unit="mL", category="Reagents", tracking_mode="by_measure",
        nomenclature_code=_nom_code(), min_stock=0,
    )
    dbs.add(nom)
    await dbs.flush()
    pkg = Package(
        nomenclature_id=nom.id, batch_number="B-IDEM",
        nominal_amount=Decimal("100"), current_amount=Decimal("100"),
        zone="in_use", location="L002-T01-00", placement_status="placed",
        opened_at=datetime.now(timezone.utc),
        datamatrix_code=f"(01){nom.nomenclature_code}(21){random.randint(1, 10**6):06d}",
    )
    dbs.add(pkg)
    await dbs.commit()
    return pkg


async def test_same_idempotency_key_does_not_duplicate(client, dbs):
    pkg = await _opened_package(dbs)
    headers = await login(client, "idem@lab.test")
    body = {
        "amount": "10", "grant_id": None, "comment": None,
        "idempotency_key": "11111111-1111-4111-8111-111111111111",
    }
    r1 = await client.post(f"/api/v1/packages/{pkg.id}/write-off", json=body, headers=headers)
    assert r1.status_code == 200
    r2 = await client.post(f"/api/v1/packages/{pkg.id}/write-off", json=body, headers=headers)
    assert r2.status_code == 200

    await dbs.refresh(pkg)
    assert pkg.current_amount == Decimal("90")  # списано ровно один раз

    cnt = await dbs.scalar(
        select(func.count()).select_from(Transaction)
        .where(Transaction.idempotency_key == body["idempotency_key"])
    )
    assert cnt == 1


async def test_without_key_each_call_writes_off(client, dbs):
    pkg = await _opened_package(dbs)
    headers = await login(client, "idem2@lab.test")
    body = {"amount": "10", "grant_id": None, "comment": None}
    r1 = await client.post(f"/api/v1/packages/{pkg.id}/write-off", json=body, headers=headers)
    r2 = await client.post(f"/api/v1/packages/{pkg.id}/write-off", json=body, headers=headers)
    assert r1.status_code == 200 and r2.status_code == 200

    await dbs.refresh(pkg)
    assert pkg.current_amount == Decimal("80")  # два разных списания