import pytest_asyncio

from helpers import login

NOTE = b"# Sterilisation protocol\nAdd acetone slowly to the chamber.\nCentrifuge at 3000 rpm.\n"


@pytest_asyncio.fixture
async def lib(tmp_path, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "library_dir", str(tmp_path))
    monkeypatch.setattr(settings, "library_use_accel", False)
    monkeypatch.setattr(settings, "library_require_mount", False)
    return tmp_path


async def _upload(client, headers, name="protocol.md", body=NOTE, **data):
    return await client.post(
        "/api/v1/library/documents",
        headers=headers,
        files={"file": (name, body, "application/octet-stream")},
        data={"title": "Sterilisation", "category": "Protocols", **data},
    )


async def test_text_extracted_on_upload(client, lib):
    admin = await login(client, "admin@lab.test")
    r = await _upload(client, admin)
    assert r.status_code == 201, r.text

    hit = await client.get("/api/v1/library/documents",
                           params={"q": "aceto", "in_content": True}, headers=admin)
    body = hit.json()
    assert body["total"] == 1
    assert body["items"][0]["content_match"] is True
    assert "⟦" in (body["items"][0]["snippet"] or "")


async def test_content_search_off_by_default(client, lib):
    admin = await login(client, "admin@lab.test")
    await _upload(client, admin)
    r = await client.get("/api/v1/library/documents", params={"q": "centrifuge"}, headers=admin)
    assert r.json()["total"] == 0


async def test_prefix_search_matches_word_start(client, lib):
    admin = await login(client, "admin@lab.test")
    await _upload(client, admin)
    r = await client.get("/api/v1/library/documents",
                         params={"q": "steri", "in_content": True}, headers=admin)
    assert r.json()["total"] == 1


async def test_image_has_no_text(client, lib):
    admin = await login(client, "admin@lab.test")
    r = await _upload(client, admin, name="scheme.png", body=b"\x89PNG\r\n\x1a\n fake")
    assert r.status_code == 201
    hit = await client.get("/api/v1/library/documents",
                           params={"q": "fake", "in_content": True}, headers=admin)
    assert hit.json()["total"] == 0


async def test_view_logged_and_deduplicated(client, lib):
    admin = await login(client, "admin@lab.test")
    doc = (await _upload(client, admin)).json()
    for _ in range(3):
        await client.get(f"/api/v1/library/documents/{doc['id']}/file", headers=admin)

    views = (await client.get(f"/api/v1/library/documents/{doc['id']}/views", headers=admin)).json()
    assert len(views) == 1
    assert views[0]["kind"] == "view"
    assert views[0]["user_name"]

    await client.get(f"/api/v1/library/documents/{doc['id']}/file",
                     params={"download": 1}, headers=admin)
    views = (await client.get(f"/api/v1/library/documents/{doc['id']}/views", headers=admin)).json()
    assert {v["kind"] for v in views} == {"view", "download"}


async def test_views_require_admin(client, lib):
    admin = await login(client, "admin@lab.test")
    doc = (await _upload(client, admin)).json()
    user = await login(client, "user@lab.test")
    r = await client.get(f"/api/v1/library/documents/{doc['id']}/views", headers=user)
    assert r.status_code == 403


async def test_reindex_fills_missing_text(client, lib):
    admin = await login(client, "admin@lab.test")
    doc = (await _upload(client, admin)).json()

    from app.database import SessionLocal
    from app.models import Document
    async with SessionLocal() as session:
        row = await session.get(Document, doc["id"])
        row.content_text = None
        await session.commit()

    r = await client.post("/api/v1/library/reindex", headers=admin)
    assert r.status_code == 200
    assert r.json()["extracted"] == 1

    hit = await client.get("/api/v1/library/documents",
                           params={"q": "chamber", "in_content": True}, headers=admin)
    assert hit.json()["total"] == 1