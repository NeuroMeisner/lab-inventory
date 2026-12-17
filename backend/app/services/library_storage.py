"""Хранилище файлов библиотеки на диске сервера.

Файлы именуются по sha256 — естественная дедупликация и защита от path traversal.
Запись потоковая: файл в сотни мегабайт не попадает в память целиком.
"""
import hashlib
import uuid
from dataclasses import dataclass
from pathlib import Path

import anyio
from fastapi import HTTPException, UploadFile

from app.config import settings

CHUNK = 1024 * 1024

ALLOWED: dict[str, str] = {
    ".pdf": "application/pdf",
    ".djvu": "image/vnd.djvu",
    ".djv": "image/vnd.djvu",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".md": "text/markdown",
    ".txt": "text/plain",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}

DJVU_EXT = {".djvu", ".djv"}


@dataclass
class StoredFile:
    file_name: str
    stored_name: str
    mime_type: str
    size_bytes: int
    sha256: str


def base_dir() -> Path:
    p = Path(settings.library_dir)
    p.mkdir(parents=True, exist_ok=True)
    return p


def path_for(stored_name: str) -> Path:
    if not stored_name or "/" in stored_name or "\\" in stored_name or stored_name.startswith("."):
        raise HTTPException(status_code=400, detail="Invalid stored file name")
    return base_dir() / stored_name


def limit_for(ext: str) -> int:
    mb = settings.library_max_djvu_mb if ext in DJVU_EXT else settings.library_max_mb
    return mb * 1024 * 1024


async def save_upload(upload: UploadFile) -> StoredFile:
    original = upload.filename or "document"
    ext = Path(original).suffix.lower()
    if ext not in ALLOWED:
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported file type '{ext or '(none)'}'. Allowed: {', '.join(sorted(ALLOWED))}",
        )

    limit = limit_for(ext)
    tmp = base_dir() / f".tmp-{uuid.uuid4().hex}"
    digest = hashlib.sha256()
    size = 0

    try:
        with tmp.open("wb") as out:
            while True:
                chunk = await upload.read(CHUNK)
                if not chunk:
                    break
                size += len(chunk)
                if size > limit:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds the {limit // (1024 * 1024)} MB limit for {ext}",
                    )
                digest.update(chunk)
                await anyio.to_thread.run_sync(out.write, chunk)

        sha = digest.hexdigest()
        final = base_dir() / f"{sha}{ext}"
        if final.exists():
            tmp.unlink(missing_ok=True)
        else:
            tmp.rename(final)

        return StoredFile(
            file_name=original[:255],
            stored_name=final.name,
            mime_type=ALLOWED[ext],
            size_bytes=size,
            sha256=sha,
        )
    finally:
        tmp.unlink(missing_ok=True)
        await upload.close()