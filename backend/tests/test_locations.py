from helpers import login, create_nomenclature, create_package


async def test_locations_summary(client):
    admin = await login(client, "admin@lab.test")
    nom = await create_nomenclature(client, admin)
    await create_package(client, admin, nom["id"], location="L002-C01-03-A")
    await create_package(client, admin, nom["id"], location="L002-C01-03-B")
    await create_package(client, admin, nom["id"], location="S041-R01-02")

    r = await client.get("/api/v1/locations/summary", headers=admin)
    assert r.status_code == 200
    body = {row["location"]: row["package_count"] for row in r.json()}
    assert body == {"L002-C01-03-A": 1, "L002-C01-03-B": 1, "S041-R01-02": 1}


async def test_locations_summary_requires_auth(client):
    r = await client.get("/api/v1/locations/summary")
    assert r.status_code == 401