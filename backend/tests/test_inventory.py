from decimal import Decimal

from sqlalchemy import select

from app.models import AuditLog, Package, Transaction
from helpers import login, create_nomenclature, create_package


async def _setup(client):
    admin = await login(client, "admin@lab.test")
    nom = await create_nomenclature(client, admin, tracking_mode="per_unit")
    p1 = await create_package(client, admin, nom["id"], location="L002-C01-01",
                             nominal_amount="10", current_amount="10")
    p2 = await create_package(client, admin, nom["id"], location="L002-C01-02",
                             nominal_amount="10", current_amount="5")
    return admin, p1, p2


async def test_open_session_snapshots_expected(client):
    admin, p1, p2 = await _setup(client)
    r = await client.post("/api/v1/inventory/sessions", json={"scope": "L002-C01"}, headers=admin)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["status"] == "open"
    assert {
        l["package_id"]: Decimal(str(l["expected_amount"]))
        for l in body["lines"]
    } == {p1["id"]: Decimal("10"), p2["id"]: Decimal("5")}
    assert body["lines"][0]["package_code"].startswith("PKG-")


async def test_close_applies_corrections_with_audit(client, dbs):
    admin, p1, p2 = await _setup(client)
    sid = (await client.post("/api/v1/inventory/sessions",
                             json={"scope": "L002-C01"}, headers=admin)).json()["id"]

    r = await client.post(f"/api/v1/inventory/sessions/{sid}/count",
                          json={"package_id": p1["id"], "counted_amount": 7}, headers=admin)
    assert r.status_code == 200
    r = await client.post(f"/api/v1/inventory/sessions/{sid}/count",
                          json={"package_id": p2["id"], "counted_amount": 5}, headers=admin)
    assert r.status_code == 200

    r = await client.post(f"/api/v1/inventory/sessions/{sid}/close",
                          json={"reason": "Плановая сверка полки"}, headers=admin)
    assert r.status_code == 200
    assert r.json()["corrections_applied"] == 1
    assert r.json()["skipped"] == 0

    await dbs.refresh(p1_obj := await dbs.get(Package, p1["id"]))
    assert p1_obj.current_amount == Decimal("7")

    txs = (await dbs.execute(select(Transaction).where(
        Transaction.package_id == p1["id"], Transaction.type == "correction"
    ))).scalars().all()
    assert len(txs) == 1
    assert "Inventory #" in txs[0].comment

    logs = (await dbs.execute(select(AuditLog).where(
        AuditLog.entity_id == p1["id"], AuditLog.field_name == "current_amount"
    ))).scalars().all()
    assert len(logs) == 1
    assert logs[0].reason.startswith("Inventory #")


async def test_close_skips_uncounted_by_default(client):
    admin, p1, _ = await _setup(client)
    sid = (await client.post("/api/v1/inventory/sessions",
                             json={"scope": "L002-C01"}, headers=admin)).json()["id"]
    await client.post(f"/api/v1/inventory/sessions/{sid}/count",
                      json={"package_id": p1["id"], "counted_amount": 4}, headers=admin)
    r = await client.post(f"/api/v1/inventory/sessions/{sid}/close",
                          json={"reason": "Частичная сверка"}, headers=admin)
    assert r.json()["corrections_applied"] == 1
    assert r.json()["skipped"] == 1


async def test_duplicate_open_scope_rejected(client):
    admin, _, _ = await _setup(client)
    await client.post("/api/v1/inventory/sessions", json={"scope": "L002-C01"}, headers=admin)
    r = await client.post("/api/v1/inventory/sessions", json={"scope": "L002-C01"}, headers=admin)
    assert r.status_code == 409


async def test_fractional_count_rejected_for_per_unit(client):
    admin, p1, _ = await _setup(client)
    sid = (await client.post("/api/v1/inventory/sessions",
                             json={"scope": "L002-C01"}, headers=admin)).json()["id"]
    r = await client.post(f"/api/v1/inventory/sessions/{sid}/count",
                          json={"package_id": p1["id"], "counted_amount": 2.5}, headers=admin)
    assert r.status_code == 400


async def test_count_after_close_rejected(client):
    admin, p1, _ = await _setup(client)
    sid = (await client.post("/api/v1/inventory/sessions",
                             json={"scope": "L002-C01"}, headers=admin)).json()["id"]
    await client.post(f"/api/v1/inventory/sessions/{sid}/close",
                      json={"reason": "Закрытие без пересчёта"}, headers=admin)
    r = await client.post(f"/api/v1/inventory/sessions/{sid}/count",
                          json={"package_id": p1["id"], "counted_amount": 1}, headers=admin)
    assert r.status_code == 409


async def test_open_requires_admin(client):
    await _setup(client)
    user = await login(client, "user@lab.test")
    r = await client.post("/api/v1/inventory/sessions", json={"scope": "L002-C01"}, headers=user)
    assert r.status_code == 403


async def test_cancel_session(client):
    admin, _, _ = await _setup(client)
    sid = (await client.post("/api/v1/inventory/sessions",
                             json={"scope": "L002-C01"}, headers=admin)).json()["id"]
    r = await client.post(f"/api/v1/inventory/sessions/{sid}/cancel", headers=admin)
    assert r.status_code == 200
    assert r.json()["status"] == "cancelled"


async def test_empty_scope_rejected(client):
    admin, _, _ = await _setup(client)
    r = await client.post("/api/v1/inventory/sessions", json={"scope": "W103-C01"}, headers=admin)
    assert r.status_code == 400