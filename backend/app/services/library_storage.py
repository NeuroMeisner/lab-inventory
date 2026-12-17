"""Хранилище файлов библиотеки на диске сервера.

Файлы именуются по sha256 — естественная дедупликация и защита от path traversal.
Запись потоковая: файл в сотни мегабайт не попадает в память целиком.
"""
import os
import hashlib
import uuid
from dataclasses import dataclass
from pathlib import Path
from dataclasses import dataclass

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
    tmp = ensure_writable_base() / f".tmp-{uuid.uuid4().hex}"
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
        final = ensure_writable_base() / f"{sha}{ext}"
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

@dataclass
class MountDetails:
    mounted: bool
    mount_point: str | None
    host_path: str | None
    source: str | None
    fs_type: str | None


def _mount_table() -> list[MountDetails]:
    """Точки монтирования из /proc/self/mountinfo — точно видит bind mounts."""
    out: list[MountDetails] = []
    try:
        with open("/proc/self/mountinfo", encoding="utf-8") as fh:
            for line in fh:
                parts = line.split()
                if len(parts) < 7 or "-" not in parts:
                    continue
                sep = parts.index("-")
                if sep + 2 >= len(parts):
                    continue
                unesc = lambda s: s.replace("\\040", " ").replace("\\011", "\t")
                out.append(MountDetails(
                    mounted=True,
                    mount_point=unesc(parts[4]),
                    host_path=unesc(parts[3]),
                    source=unesc(parts[sep + 2]),
                    fs_type=parts[sep + 1],
                ))
    except OSError:
        return []
    return out


def mount_details(path: Path) -> MountDetails:
    target = str(path)
    for m in _mount_table():
        if m.mount_point == target:
            return m
    return MountDetails(mounted=False, mount_point=None, host_path=None, source=None, fs_type=None)


def ensure_writable_base() -> Path:
    """Каталог для записи. При LIBRARY_REQUIRE_MOUNT=true отказываемся писать
    в непримонтированный каталог — иначе файлы погибли бы при пересборке."""
    base = base_dir()
    if settings.library_require_mount and not mount_details(base).mounted:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Storage volume is not mounted at {base}. "
                "Add the bind mount in docker-compose and restart the container — "
                "writing here would lose files on rebuild."
            ),
        )
    return base


def storage_diagnostics() -> dict:
    base = Path(settings.library_dir)
    inbox = Path(settings.library_inbox_dir)
    exists = base.is_dir()

    writable = False
    if exists:
        probe = base / f".probe-{uuid.uuid4().hex}"
        try:
            probe.write_bytes(b"")
            writable = True
        except OSError:
            writable = False
        finally:
            probe.unlink(missing_ok=True)

    files = [p for p in base.iterdir() if p.is_file() and not p.name.startswith(".")] if exists else []
    inbox_files = [p for p in inbox.rglob("*") if p.is_file()] if inbox.is_dir() else []

    lib_mount = mount_details(base)
    inbox_mount = mount_details(inbox)

    return {
        "library_dir": str(base),
        "library_host_path": settings.library_host_path,
        "inbox_dir": str(inbox),
        "inbox_host_path": settings.library_inbox_host_path,
        "library_exists": exists,
        "library_writable": writable,
        "library_mounted": lib_mount.mounted,
        "file_count": len(files),
        "total_bytes": sum(p.stat().st_size for p in files),
        "inbox_exists": inbox.is_dir(),
        "inbox_file_count": len(inbox_files),
        "require_mount": settings.library_require_mount,
        "library_mount": {
            "mounted": lib_mount.mounted, "mount_point": lib_mount.mount_point,
            "host_path": lib_mount.host_path, "source": lib_mount.source, "fs_type": lib_mount.fs_type,
        },
        "inbox_mount": {
            "mounted": inbox_mount.mounted, "mount_point": inbox_mount.mount_point,
            "host_path": inbox_mount.host_path, "source": inbox_mount.source, "fs_type": inbox_mount.fs_type,
        },
    }