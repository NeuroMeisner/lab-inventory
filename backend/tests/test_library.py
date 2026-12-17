import pytest
import pytest_asyncio

from helpers import login

PDF = b"%PDF-1.4 lab manual"


@pytest_asyncio.fixture
async def lib(tmp_path, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "library_dir", str(tmp_path))
    monkeypatch.setattr(settings, "library_use_accel", False)
    monkeypatch.setattr(settings, "library_require_mount", False)
    return tmp_path


async def _upload(client, headers, name="manual.pdf", body=PDF, **data):
    payload = {"title": "Autoclave manual", "category": "Instruments", **data}
    return await client.post(
        "/api/v1/library/documents",
        headers=headers,
        files={"file": (name, body, "application/octet-stream")},
        data=payload,
    )


async def test_upload_and_download(client, lib):
    admin = await login(client, "admin@lab.test")
    r = await _upload(client, admin, tags="safety, autoclave")
    assert r.status_code == 201, r.text
    doc = r.json()
    assert doc["version"] == 1
    assert doc["size_bytes"] == len(PDF)
    assert doc["tags"] == ["safety", "autoclave"]

    f = await client.get(f"/api/v1/library/documents/{doc['id']}/file", headers=admin)
    assert f.status_code == 200
    assert f.content == PDF


async def test_upload_requires_admin(client, lib):
    user = await login(client, "user@lab.test")
    r = await _upload(client, user)
    assert r.status_code == 403


async def test_unsupported_extension_rejected(client, lib):
    admin = await login(client, "admin@lab.test")
    r = await _upload(client, admin, name="tool.exe", body=b"MZ")
    assert r.status_code == 415


async def test_size_limit_enforced(client, lib, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "library_max_mb", 0)
    admin = await login(client, "admin@lab.test")
    r = await _upload(client, admin)
    assert r.status_code == 413


async def test_djvu_gets_higher_limit(client, lib, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "library_max_mb", 0)
    monkeypatch.setattr(settings, "library_max_djvu_mb", 300)
    admin = await login(client, "admin@lab.test")
    r = await _upload(client, admin, name="book.djvu", body=b"AT&TFORM djvu")
    assert r.status_code == 201
    assert r.json()["mime_type"] == "image/vnd.djvu"


async def test_deduplication_by_hash(client, lib):
    admin = await login(client, "admin@lab.test")
    a = await _upload(client, admin, title="Copy A")
    b = await _upload(client, admin, title="Copy B")
    assert a.json()["sha256"] == b.json()["sha256"]
    assert len([p for p in lib.iterdir() if not p.name.startswith(".tmp-")]) == 1


async def test_categories_with_counts(client, lib):
    admin = await login(client, "admin@lab.test")
    await _upload(client, admin, title="A", category="Instruments")
    await _upload(client, admin, title="B", category="Instruments", body=b"%PDF other")
    await _upload(client, admin, title="C", category="Protocols", body=b"%PDF third")
    r = await client.get("/api/v1/library/categories", headers=admin)
    assert r.status_code == 200
    assert {c["category"]: c["count"] for c in r.json()} == {"Instruments": 2, "Protocols": 1}


async def test_search_and_tag_filter(client, lib):
    admin = await login(client, "admin@lab.test")
    await _upload(client, admin, title="Autoclave manual", tags="safety")
    await _upload(client, admin, title="Centrifuge guide", body=b"%PDF two", tags="rotor")

    r = await client.get("/api/v1/library/documents", params={"q": "centrifuge"}, headers=admin)
    assert r.json()["total"] == 1
    r = await client.get("/api/v1/library/documents", params={"tag": "safety"}, headers=admin)
    assert r.json()["total"] == 1


async def test_new_revision_keeps_history(client, lib):
    admin = await login(client, "admin@lab.test")
    doc = (await _upload(client, admin)).json()
    r = await client.post(
        f"/api/v1/library/documents/{doc['id']}/revision",
        headers=admin,
        files={"file": ("manual_v2.pdf", b"%PDF-1.4 revised", "application/pdf")},
        data={"note": "Updated safety chapter"},
    )
    assert r.status_code == 200
    assert r.json()["version"] == 2

    revs = (await client.get(f"/api/v1/library/documents/{doc['id']}/revisions", headers=admin)).json()
    assert [x["version"] for x in revs] == [2, 1]
    assert revs[0]["note"] == "Updated safety chapter"


async def test_archive_and_restore(client, lib):
    admin = await login(client, "admin@lab.test")
    doc = (await _upload(client, admin)).json()
    assert (await client.delete(f"/api/v1/library/documents/{doc['id']}", headers=admin)).status_code == 204

    assert (await client.get("/api/v1/library/documents", headers=admin)).json()["total"] == 0
    archived = await client.get("/api/v1/library/documents",
                                params={"include_archived": True}, headers=admin)
    assert archived.json()["total"] == 1

    r = await client.post(f"/api/v1/library/documents/{doc['id']}/restore", headers=admin)
    assert r.status_code == 200
    assert r.json()["is_archived"] is False


async def test_update_metadata_moves_category(client, lib):
    admin = await login(client, "admin@lab.test")
    doc = (await _upload(client, admin)).json()
    r = await client.put(f"/api/v1/library/documents/{doc['id']}",
                         json={"category": "Safety", "tags": ["ppe"]}, headers=admin)
    assert r.status_code == 200
    assert r.json()["category"] == "Safety"
    assert r.json()["tags"] == ["ppe"]