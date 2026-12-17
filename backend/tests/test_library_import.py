from pathlib import Path

import pytest_asyncio

from helpers import login

PDF = b"%PDF-1.4 manual"
MD = b"# PCR setup\nUse sterile tips. Centrifuge briefly.\n"


@pytest_asyncio.fixture
async def libenv(tmp_path, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "library_dir", str(tmp_path / "store"))
    monkeypatch.setattr(settings, "library_inbox_dir", str(tmp_path / "inbox"))
    monkeypatch.setattr(settings, "library_use_accel", False)
    monkeypatch.setattr(settings, "library_require_mount", False)
    return tmp_path


def _mk(root: Path, rel: str, body: bytes) -> Path:
    p = root / "inbox" / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(body)
    return p


async def test_inbox_preview_classifies(client, libenv):
    admin = await login(client, "admin@lab.test")
    _mk(libenv, "Books/chemistry.pdf", PDF)
    _mk(libenv, "Protocols/pcr_setup.md", MD)
    _mk(libenv, "loose_file.pdf", PDF)
    _mk(libenv, "Bad/tool.exe", b"MZ")

    r = await client.get("/api/v1/library/import/preview", headers=admin)
    assert r.status_code == 200, r.text
    body = r.json()
    by_name = {x["file_name"]: x for x in body["files"]}
    assert by_name["chemistry.pdf"]["category"] == "Books"
    assert by_name["pcr_setup.md"]["category"] == "Protocols"
    assert by_name["loose_file.pdf"]["category"] == "Other"
    assert by_name["tool.exe"]["status"] == "unsupported"
    assert by_name["chemistry.pdf"]["status"] == "ready"
    assert body["ready_count"] == 3


async def test_import_creates_moves_and_indexes(client, libenv):
    admin = await login(client, "admin@lab.test")
    _mk(libenv, "Protocols/pcr_setup.md", MD)
    _mk(libenv, "Books/chemistry.pdf", PDF)

    r = await client.post("/api/v1/library/import", headers=admin)
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["created"] == 2
    assert res["failed"] == 0
    assert res["indexed"] == 1  # текст есть только у .md

    # файлы перенесены, приёмная зона пуста
    assert not (libenv / "inbox" / "Protocols" / "pcr_setup.md").exists()
    assert not (libenv / "inbox" / "Books").exists()

    # документы появились и ищутся по тексту
    hit = await client.get("/api/v1/library/documents",
                           params={"q": "centrifuge", "in_content": True}, headers=admin)
    assert hit.json()["total"] == 1
    assert hit.json()["items"][0]["category"] == "Protocols"


async def test_import_skips_duplicates_on_second_run(client, libenv):
    admin = await login(client, "admin@lab.test")
    _mk(libenv, "Books/chemistry.pdf", PDF)
    await client.post("/api/v1/library/import", headers=admin)

    # имитируем повторную загрузку того же имени
    _mk(libenv, "Books/chemistry.pdf", PDF)
    r = await client.post("/api/v1/library/import", headers=admin)
    res = r.json()
    assert res["created"] == 0
    assert res["skipped"] == 1
    assert res["items"][0]["status"] == "duplicate"


async def test_import_requires_admin(client, libenv):
    await login(client, "admin@lab.test")
    user = await login(client, "user@lab.test")
    r = await client.get("/api/v1/library/import/preview", headers=user)
    assert r.status_code == 403
    r = await client.post("/api/v1/library/import", headers=user)
    assert r.status_code == 403

async def test_purge_removes_leftovers_and_keeps_ready(client, libenv):
    admin = await login(client, "admin@lab.test")
    _mk(libenv, "Protocols/pcr_setup.md", MD)
    _mk(libenv, "Bad/tool.exe", b"MZ")
    _mk(libenv, "Books/chemistry.pdf", PDF)
    await client.post("/api/v1/library/import", headers=admin)

    # после импорта в приёмной зоне остался только .exe
    _mk(libenv, "Books/chemistry.pdf", PDF)  # станет duplicate
    r = await client.post("/api/v1/library/import/purge", json={}, headers=admin)
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["deleted"] == 2
    assert res["failed"] == 0
    assert res["freed_bytes"] > 0
    assert not (libenv / "inbox" / "Bad" / "tool.exe").exists()
    assert not (libenv / "inbox" / "Books" / "chemistry.pdf").exists()


async def test_purge_never_touches_ready_files(client, libenv):
    admin = await login(client, "admin@lab.test")
    _mk(libenv, "Protocols/keep_me.md", MD)
    _mk(libenv, "Bad/tool.exe", b"MZ")

    r = await client.post("/api/v1/library/import/purge", json={}, headers=admin)
    assert r.json()["deleted"] == 1
    assert (libenv / "inbox" / "Protocols" / "keep_me.md").exists()


async def test_purge_rejects_ready_status(client, libenv):
    admin = await login(client, "admin@lab.test")
    _mk(libenv, "Protocols/keep_me.md", MD)
    r = await client.post("/api/v1/library/import/purge",
                          json={"statuses": ["ready"]}, headers=admin)
    assert r.status_code == 400
    assert (libenv / "inbox" / "Protocols" / "keep_me.md").exists()


async def test_purge_requires_admin(client, libenv):
    await login(client, "admin@lab.test")
    user = await login(client, "user@lab.test")
    r = await client.post("/api/v1/library/import/purge", json={}, headers=user)
    assert r.status_code == 403