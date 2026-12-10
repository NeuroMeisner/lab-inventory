from helpers import login, create_nomenclature, create_package


async def test_packages_location_prefix_filters(client):
    admin = await login(client, "admin@lab.test")
    nom = await create_nomenclature(client, admin)
    await create_package(client, admin, nom["id"], location="L002-RF01-01")
    await create_package(client, admin, nom["id"], location="L002-RF01-02")
    await create_package(client, admin, nom["id"], location="L002-C01-03")

    r = await client.get("/api/v1/packages", params={"location_prefix": "L002-RF01"}, headers=admin)
    assert r.status_code == 200
    locs = {p["location"] for p in r.json()["items"]}
    assert locs == {"L002-RF01-01", "L002-RF01-02"}

    r = await client.get("/api/v1/packages", params={"location_prefix": "L002-C01-03"}, headers=admin)
    assert r.json()["total"] == 1