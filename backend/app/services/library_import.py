"""Приёмная зона библиотеки: сканирование, классификация и перенос файлов.

Раскладка приёмной зоны:  library_inbox/<Категория>/файлы...
Имя папки верхнего уровня становится категорией документа.
Файлы в корне приёмной зоны попадают в категорию «Other».
"""
import os
import hashlib
import shutil
import uuid
from dataclasses import dataclass
from pathlib import Path

from app.config import settings
from app.services import library_storage as storage

PURGEABLE = {"unsupported", "too_large", "duplicate"}

@dataclass
class InboxFile:
    rel_path: str
    file_name: str
    category: str
    size_bytes: int


def inbox_dir() -> Path:
    return Path(settings.library_inbox_dir)


def normalize_category(raw: str) -> str:
    cleaned = (raw or "").strip()
    return cleaned[:80].title() if cleaned else "Other"


def scan_files() -> list[InboxFile]:
    root = inbox_dir()
    out: list[InboxFile] = []
    if not root.exists():
        return out
    for p in sorted(root.rglob("*")):
        if not p.is_file() or p.name.startswith("."):
            continue
        rel = p.relative_to(root)
        parts = rel.parts
        category = normalize_category(parts[0]) if len(parts) > 1 else "Other"
        out.append(InboxFile(
            rel_path=str(rel).replace("\\", "/"),
            file_name=p.name,
            category=category,
            size_bytes=p.stat().st_size,
        ))
    return out


def classify(f: InboxFile, existing_names: set[str]) -> tuple[str, str | None]:
    """Возвращает (статус, причина). Статусы: ready|duplicate|unsupported|too_large."""
    if f.file_name in existing_names:
        return "duplicate", "Already imported (same file name)"
    ext = Path(f.file_name).suffix.lower()
    if ext not in storage.ALLOWED:
        return "unsupported", f'Unsupported type "{ext or "(none)"}"'
    if f.size_bytes == 0:
        return "unsupported", "File is empty"
    limit = storage.limit_for(ext)
    if f.size_bytes > limit:
        return "too_large", f"Exceeds {limit // (1024 * 1024)} MB"
    return "ready", None


def title_from_name(name: str) -> str:
    base = name.rsplit(".", 1)[0]
    return base.replace("_", " ").strip()


def store_file_to_library(src: Path) -> storage.StoredFile:
    """Синхронный потоковый перенос файла в хранилище с именем по sha256."""
    ext = src.suffix.lower()
    digest = hashlib.sha256()
    tmp = storage.ensure_writable_base() / f".tmp-{uuid.uuid4().hex}"
    size = 0
    try:
        with src.open("rb") as fin, tmp.open("wb") as fout:
            while True:
                chunk = fin.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                digest.update(chunk)
                fout.write(chunk)
        sha = digest.hexdigest()
        final = storage.ensure_writable_base() / f"{sha}{ext}"
        if final.exists():
            tmp.unlink(missing_ok=True)
        else:
            tmp.rename(final)
        return storage.StoredFile(
            file_name=src.name[:255],
            stored_name=final.name,
            mime_type=storage.ALLOWED[ext],
            size_bytes=size,
            sha256=sha,
        )
    finally:
        tmp.unlink(missing_ok=True)


def cleanup_empty_dirs() -> None:
    root = inbox_dir()
    if not root.exists():
        return
    for d in sorted(
        [p for p in root.rglob("*") if p.is_dir()],
        key=lambda x: len(x.parts), reverse=True,
    ):
        try:
            d.rmdir()
        except OSError:
            pass

def delete_inbox_file(rel_path: str) -> int:
    """Удаляет файл приёмной зоны, возвращает освобождённые байты.

    Путь берётся только из собственного сканирования; дополнительная проверка
    гарантирует, что удалить что-то вне приёмной зоны невозможно.
    """
    root = inbox_dir().resolve()
    target = (root / rel_path).resolve()
    if not str(target).startswith(str(root) + os.sep):
        raise ValueError("Path escapes the inbox directory")
    if not target.is_file():
        return 0
    size = target.stat().st_size
    target.unlink()
    return size