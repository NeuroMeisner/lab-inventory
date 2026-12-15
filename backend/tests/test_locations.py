from helpers import login, create_nomenclature, create_package


async def test_create_location_defaults_by_furniture_type(client):
    admin = await login(client, "admin@lab.test")
    r = await client.post("/api/v1/locations", json={"code": "L002-C01"}, headers=admin)
    assert r.status_code == 201
    assert r.json()["code"] == "L002-C01"
    assert r.json()["shelf_count"] == 5  # шкаф (C) по умолчанию 5 полок

    r = await client.post("/api/v1/locations", json={"code": "L002-RF01"}, headers=admin)
    assert r.json()["shelf_count"] == 4  # холодильник (RF) по умолчанию 4


async def test_update_location_shelf_count(client):
    admin = await login(client, "admin@lab.test")
    await client.post("/api/v1/locations", json={"code": "S041-R01"}, headers=admin)
    r = await client.put("/api/v1/locations/S041-R01", json={"shelf_count": 7}, headers=admin)
    assert r.status_code == 200
    assert r.json()["shelf_count"] == 7


async def test_map_shows_empty_shelves(client):
    admin = await login(client, "admin@lab.test")
    await client.post("/api/v1/locations", json={"code": "L002-C01", "shelf_count": 3}, headers=admin)
    nom = await create_nomenclature(client, admin)
    await create_package(client, admin, nom["id"], location="L002-C01-02")

    r = await client.get("/api/v1/locations/map", headers=admin)
    assert r.status_code == 200
    entry = next(x for x in r.json() if x["code"] == "L002-C01")
    assert entry["in_directory"] is True
    assert [(s["shelf"], s["package_count"]) for s in entry["shelves"]] == [
        ("01", 0), ("02", 1), ("03", 0),
    ]


async def test_delete_location_blocked_when_packages_exist(client):
    admin = await login(client, "admin@lab.test")
    await client.post("/api/v1/locations", json={"code": "L002-T01"}, headers=admin)
    nom = await create_nomenclature(client, admin)
    await create_package(client, admin, nom["id"], location="L002-T01-01")

    r = await client.delete("/api/v1/locations/L002-T01", headers=admin)
    assert r.status_code == 409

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

async def test_locations_list_includes_package_count(client):
    admin = await login(client, "admin@lab.test")
    await client.post("/api/v1/locations", json={"code": "L002-C01"}, headers=admin)
    nom = await create_nomenclature(client, admin)
    await create_package(client, admin, nom["id"], location="L002-C01-01-A")
    await create_package(client, admin, nom["id"], location="L002-C01-02")

    r = await client.get("/api/v1/locations", headers=admin)
    assert r.status_code == 200
    entry = next(x for x in r.json() if x["code"] == "L002-C01")
    assert entry["package_count"] == 2