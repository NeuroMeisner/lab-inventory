from helpers import login, create_nomenclature


async def test_categories_returns_unique_sorted(client):
    admin = await login(client, "admin@lab.test")
    await create_nomenclature(client, admin, name="Item A", category="Reagents", unit="pcs")
    await create_nomenclature(client, admin, name="Item B", category="Reagents", unit="mL")
    await create_nomenclature(client, admin, name="Item C", category="Consumables", unit="pcs")

    r = await client.get("/api/v1/nomenclature/categories", headers=admin)
    assert r.status_code == 200
    assert r.json() == ["Consumables", "Reagents"]


async def test_categories_requires_auth(client):
    r = await client.get("/api/v1/nomenclature/categories")
    assert r.status_code == 401

async def test_manufacturers_returns_unique_sorted(client):
    admin = await login(client, "admin@lab.test")
    await create_nomenclature(client, admin, name="Item A", category="Reagents", unit="pcs", manufacturer="Sigma")
    await create_nomenclature(client, admin, name="Item B", category="Reagents", unit="mL", manufacturer="Sigma")
    await create_nomenclature(client, admin, name="Item C", category="Consumables", unit="pcs", manufacturer="Biofil")

    r = await client.get("/api/v1/nomenclature/manufacturers", headers=admin)
    assert r.status_code == 200
    assert r.json() == ["Biofil", "Sigma"]


async def test_manufacturers_requires_auth(client):
    r = await client.get("/api/v1/nomenclature/manufacturers")
    assert r.status_code == 401