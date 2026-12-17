from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import anyio
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_admin
from app.config import settings
from app.database import get_db
from app.models import AuditLog, Document, DocumentRevision, DocumentView, User
from app.services import library_import
from app.schemas import (
    DocumentOut, DocumentPage, DocumentRevisionOut, DocumentUpdate, DocumentViewOut,
    LibraryCategory, LibraryReindexResult,
    InboxPreview, InboxFileOut, ImportResult, ImportItemResult, 
    InboxPurgeRequest, InboxPurgeResult, InboxPurgeItem, LibraryStorageInfo,
)
from app.services import library_storage as storage
from app.services.library_text import HEADLINE_OPTS, extract_text, prefix_tsquery

router = APIRouter(prefix="/library", tags=["library"])

VIEW_DEDUP_SECONDS = 60


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _split_tags(raw: str | None) -> list[str]:
    if not raw:
        return []
    return [t.strip() for t in raw.split(",") if t.strip()][:20]


async def _doc_or_404(db: AsyncSession, doc_id: int) -> Document:
    doc = await db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found")
    return doc


async def _index_document(doc: Document) -> bool:
    path = storage.path_for(doc.stored_name)
    if not path.exists():
        return False
    text = await anyio.to_thread.run_sync(extract_text, path, doc.mime_type)
    doc.content_text = text
    return text is not None


def _meta_filter(q: str):
    like = f"%{q}%"
    return or_(
        Document.title.ilike(like),
        Document.description.ilike(like),
        Document.file_name.ilike(like),
        func.coalesce(func.array_to_string(Document.tags, " "), "").ilike(like),
    )


@router.get("/categories", response_model=list[LibraryCategory])
async def list_categories(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    rows = (await db.execute(
        select(Document.category, func.count(Document.id))
        .where(Document.is_archived.is_(False))
        .group_by(Document.category)
        .order_by(Document.category)
    )).all()
    return [LibraryCategory(category=c, count=int(n)) for c, n in rows]


@router.get("/documents", response_model=DocumentPage)
async def list_documents(
    q: str | None = None,
    category: str | None = None,
    tag: str | None = None,
    in_content: bool = False,
    include_archived: bool = False,
    limit: int = Query(default=50, le=200),
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    stmt = select(Document)
    if not include_archived:
        stmt = stmt.where(Document.is_archived.is_(False))
    if category:
        stmt = stmt.where(Document.category == category)
    if tag:
        stmt = stmt.where(Document.tags.contains([tag]))

    tsq = prefix_tsquery(q) if (q and in_content) else None
    match_expr = Document.content_tsv.op("@@")(func.to_tsquery("simple", tsq)) if tsq else None

    if q:
        stmt = stmt.where(or_(_meta_filter(q), match_expr) if match_expr is not None else _meta_filter(q))

    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = (await db.execute(
        stmt.order_by(Document.category, Document.title).limit(limit).offset(offset)
    )).scalars().all()

    snippets: dict[int, tuple[str | None, bool]] = {}
    if tsq and rows:
        headline = case(
            (match_expr, func.ts_headline("simple", Document.content_text,
                                         func.to_tsquery("simple", tsq), HEADLINE_OPTS)),
            else_=None,
        )
        hit_rows = (await db.execute(
            select(Document.id, headline, match_expr).where(Document.id.in_([r.id for r in rows]))
        )).all()
        snippets = {row[0]: (row[1], bool(row[2])) for row in hit_rows}

    items = []
    for r in rows:
        out = DocumentOut.model_validate(r)
        if r.id in snippets:
            out.snippet, out.content_match = snippets[r.id]
        items.append(out)

    return DocumentPage(items=items, total=total or 0, limit=limit, offset=offset)


@router.get("/documents/{doc_id}", response_model=DocumentOut)
async def get_document(
    doc_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    return DocumentOut.model_validate(await _doc_or_404(db, doc_id))


@router.get("/documents/{doc_id}/revisions", response_model=list[DocumentRevisionOut])
async def list_revisions(
    doc_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    await _doc_or_404(db, doc_id)
    rows = (await db.execute(
        select(DocumentRevision)
        .where(DocumentRevision.document_id == doc_id)
        .order_by(DocumentRevision.version.desc())
    )).scalars().all()
    return [DocumentRevisionOut.model_validate(r) for r in rows]


@router.get("/documents/{doc_id}/views", response_model=list[DocumentViewOut])
async def document_views(
    doc_id: int,
    limit: int = Query(default=50, le=200),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    await _doc_or_404(db, doc_id)
    rows = (await db.execute(
        select(DocumentView, Document.title, User.full_name)
        .join(Document, Document.id == DocumentView.document_id)
        .outerjoin(User, User.id == DocumentView.user_id)
        .where(DocumentView.document_id == doc_id)
        .order_by(DocumentView.viewed_at.desc())
        .limit(limit)
    )).all()
    return [
        DocumentViewOut(
            id=v.id, document_id=v.document_id, document_title=title,
            user_id=v.user_id, user_name=name, kind=v.kind,
            version=v.version, viewed_at=v.viewed_at,
        )
        for v, title, name in rows
    ]


@router.get("/views", response_model=list[DocumentViewOut])
async def recent_views(
    document_id: int | None = None,
    user_id: int | None = None,
    limit: int = Query(default=100, le=300),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    stmt = (
        select(DocumentView, Document.title, User.full_name)
        .join(Document, Document.id == DocumentView.document_id)
        .outerjoin(User, User.id == DocumentView.user_id)
    )
    if document_id:
        stmt = stmt.where(DocumentView.document_id == document_id)
    if user_id:
        stmt = stmt.where(DocumentView.user_id == user_id)
    rows = (await db.execute(stmt.order_by(DocumentView.viewed_at.desc()).limit(limit))).all()
    return [
        DocumentViewOut(
            id=v.id, document_id=v.document_id, document_title=title,
            user_id=v.user_id, user_name=name, kind=v.kind,
            version=v.version, viewed_at=v.viewed_at,
        )
        for v, title, name in rows
    ]


@router.get("/documents/{doc_id}/file")
async def get_file(
    doc_id: int,
    download: int = Query(default=0, description="1 = force download"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    doc = await _doc_or_404(db, doc_id)
    path = storage.path_for(doc.stored_name)
    if not path.exists():
        raise HTTPException(status_code=404, detail="File is missing on the server")

    action = "download" if download else "view"
    duplicate = await db.scalar(
        select(DocumentView.id).where(
            DocumentView.document_id == doc.id,
            DocumentView.user_id == user.id,
            DocumentView.kind == action,
            DocumentView.viewed_at > utcnow() - timedelta(seconds=VIEW_DEDUP_SECONDS),
        ).limit(1)
    )
    if duplicate is None:
        db.add(DocumentView(
            document_id=doc.id, user_id=user.id, kind=action, version=doc.version,
        ))
        await db.commit()

    inline_ok = doc.mime_type in (
        "application/pdf", "image/png", "image/jpeg", "text/plain", "text/markdown",
    )
    disposition = "attachment" if (download or not inline_ok) else "inline"
    cd = f"{disposition}; filename*=UTF-8''{quote(doc.file_name)}"

    if settings.library_use_accel:
        return Response(status_code=200, headers={
            "X-Accel-Redirect": f"{settings.library_accel_prefix}{doc.stored_name}",
            "Content-Type": doc.mime_type,
            "Content-Disposition": cd,
        })
    return FileResponse(
        path, media_type=doc.mime_type, filename=doc.file_name,
        content_disposition_type=disposition,
    )


@router.post("/documents", response_model=DocumentOut, status_code=201)
async def create_document(
    file: UploadFile = File(...),
    title: str = Form(...),
    category: str = Form(...),
    description: str | None = Form(None),
    tags: str | None = Form(None),
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    stored = await storage.save_upload(file)
    doc = Document(
        title=title.strip()[:255],
        category=category.strip()[:80],
        description=description,
        tags=_split_tags(tags),
        file_name=stored.file_name,
        stored_name=stored.stored_name,
        mime_type=stored.mime_type,
        size_bytes=stored.size_bytes,
        sha256=stored.sha256,
        version=1,
        uploaded_by_id=admin.id,
    )
    db.add(doc)
    await db.flush()
    await _index_document(doc)
    db.add(DocumentRevision(
        document_id=doc.id, version=1,
        file_name=stored.file_name, stored_name=stored.stored_name,
        mime_type=stored.mime_type, size_bytes=stored.size_bytes, sha256=stored.sha256,
        note="Initial upload", uploaded_by_id=admin.id,
    ))
    db.add(AuditLog(
        entity_type="document", entity_id=doc.id, field_name="created",
        new_value=f"{doc.title} ({doc.category})", changed_by_id=admin.id,
    ))
    await db.commit()
    await db.refresh(doc)
    return DocumentOut.model_validate(doc)


@router.put("/documents/{doc_id}", response_model=DocumentOut)
async def update_document(
    doc_id: int,
    payload: DocumentUpdate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    doc = await _doc_or_404(db, doc_id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        old = getattr(doc, field)
        if old != value:
            db.add(AuditLog(
                entity_type="document", entity_id=doc.id, field_name=field,
                old_value=str(old), new_value=str(value), changed_by_id=admin.id,
            ))
        setattr(doc, field, value)
    doc.updated_at = utcnow()
    await db.commit()
    await db.refresh(doc)
    return DocumentOut.model_validate(doc)


@router.post("/documents/{doc_id}/revision", response_model=DocumentOut)
async def add_revision(
    doc_id: int,
    file: UploadFile = File(...),
    note: str | None = Form(None),
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    doc = await _doc_or_404(db, doc_id)
    stored = await storage.save_upload(file)
    doc.version += 1
    doc.file_name = stored.file_name
    doc.stored_name = stored.stored_name
    doc.mime_type = stored.mime_type
    doc.size_bytes = stored.size_bytes
    doc.sha256 = stored.sha256
    doc.content_text = None
    doc.updated_at = utcnow()
    await _index_document(doc)
    db.add(DocumentRevision(
        document_id=doc.id, version=doc.version,
        file_name=stored.file_name, stored_name=stored.stored_name,
        mime_type=stored.mime_type, size_bytes=stored.size_bytes, sha256=stored.sha256,
        note=note, uploaded_by_id=admin.id,
    ))
    db.add(AuditLog(
        entity_type="document", entity_id=doc.id, field_name="version",
        new_value=str(doc.version), changed_by_id=admin.id, reason=note,
    ))
    await db.commit()
    await db.refresh(doc)
    return DocumentOut.model_validate(doc)


@router.post("/reindex", response_model=LibraryReindexResult)
async def reindex(
    force: bool = Query(default=False, description="re-extract even if text already present"),
    limit: int = Query(default=200, le=1000),
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    stmt = select(Document)
    if not force:
        stmt = stmt.where(Document.content_text.is_(None))
    docs = (await db.execute(stmt.order_by(Document.id).limit(limit))).scalars().all()

    processed = extracted = skipped = 0
    for doc in docs:
        processed += 1
        if await _index_document(doc):
            extracted += 1
        else:
            skipped += 1
    await db.commit()

    remaining = await db.scalar(
        select(func.count()).select_from(Document).where(Document.content_text.is_(None))
    ) or 0
    db.add(AuditLog(
        entity_type="library", field_name="reindex",
        new_value=f"{extracted}/{processed}", changed_by_id=admin.id,
    ))
    await db.commit()
    return LibraryReindexResult(
        processed=processed, extracted=extracted, skipped=skipped, remaining=int(remaining),
    )

@router.get("/import/preview", response_model=InboxPreview)
async def inbox_preview(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Список файлов в приёмной зоне без их импорта."""
    files = library_import.scan_files()
    existing = set((await db.execute(select(Document.file_name))).scalars().all())
    items: list[InboxFileOut] = []
    ready = 0
    for f in files:
        status, reason = library_import.classify(f, existing)
        items.append(InboxFileOut(
            rel_path=f.rel_path, file_name=f.file_name, category=f.category,
            size_bytes=f.size_bytes, status=status, reason=reason,
        ))
        if status == "ready":
            ready += 1
    return InboxPreview(
        inbox_dir=str(library_import.inbox_dir()),
        inbox_host_path=settings.library_inbox_host_path,
        files=items,
        ready_count=ready,
    )

@router.get("/storage-info", response_model=LibraryStorageInfo)
async def storage_info(_: User = Depends(require_admin)):
    return LibraryStorageInfo(**await anyio.to_thread.run_sync(storage.storage_diagnostics))

@router.post("/import", response_model=ImportResult)
async def run_import(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Импортирует файлы из приёмной зоны в библиотеку."""
    root = library_import.inbox_dir()
    files = library_import.scan_files()
    existing = set((await db.execute(select(Document.file_name))).scalars().all())

    created = skipped = failed = indexed = 0
    results: list[ImportItemResult] = []

    for f in files:
        status, reason = library_import.classify(f, existing)
        if status != "ready":
            skipped += 1
            results.append(ImportItemResult(
                rel_path=f.rel_path, file_name=f.file_name, category=f.category,
                status=status, reason=reason, doc_id=None,
            ))
            continue

        src = root / f.rel_path
        try:
            stored = await anyio.to_thread.run_sync(library_import.store_file_to_library, src)
            title = library_import.title_from_name(f.file_name)
            doc = Document(
                title=title or f.file_name,
                category=f.category,
                file_name=stored.file_name,
                stored_name=stored.stored_name,
                mime_type=stored.mime_type,
                size_bytes=stored.size_bytes,
                sha256=stored.sha256,
                version=1,
                uploaded_by_id=admin.id,
            )
            db.add(doc)
            await db.flush()

            path = storage.path_for(stored.stored_name)
            text = await anyio.to_thread.run_sync(extract_text, path, stored.mime_type)
            doc.content_text = text

            db.add(DocumentRevision(
                document_id=doc.id, version=1,
                file_name=stored.file_name, stored_name=stored.stored_name,
                mime_type=stored.mime_type, size_bytes=stored.size_bytes, sha256=stored.sha256,
                note="Imported from inbox", uploaded_by_id=admin.id,
            ))
            db.add(AuditLog(
                entity_type="document", entity_id=doc.id, field_name="created",
                new_value=f"{doc.title} ({doc.category})", changed_by_id=admin.id,
                reason="Imported from inbox",
            ))
            await db.commit()

            src.unlink(missing_ok=True)
            existing.add(f.file_name)
            created += 1
            if text:
                indexed += 1
            results.append(ImportItemResult(
                rel_path=f.rel_path, file_name=f.file_name, category=f.category,
                status="created", reason=None, doc_id=doc.id,
            ))
        except Exception as exc:  # noqa: BLE001 — отчёт по каждому файлу
            failed += 1
            results.append(ImportItemResult(
                rel_path=f.rel_path, file_name=f.file_name, category=f.category,
                status="error", reason=str(exc), doc_id=None,
            ))

    library_import.cleanup_empty_dirs()
    return ImportResult(
        created=created, skipped=skipped, failed=failed, indexed=indexed, items=results,
    )

@router.post("/import/purge", response_model=InboxPurgeResult)
async def purge_inbox(
    payload: InboxPurgeRequest,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Удаляет из приёмной зоны файлы, которые импортёр всё равно не примет.

    Статусы пересчитываются на сервере в момент удаления — клиент не передаёт
    пути и не может повлиять на выбор файлов. Файлы 'ready' не удаляются.
    """
    requested = set(payload.statuses) & library_import.PURGEABLE
    if not requested:
        raise HTTPException(
            status_code=400,
            detail="Only unsupported, too_large and duplicate files can be removed",
        )

    files = library_import.scan_files()
    existing = set((await db.execute(select(Document.file_name))).scalars().all())

    deleted = failed = freed = 0
    items: list[InboxPurgeItem] = []

    for f in files:
        status, reason = library_import.classify(f, existing)
        if status not in requested:
            continue
        try:
            size = await anyio.to_thread.run_sync(library_import.delete_inbox_file, f.rel_path)
            deleted += 1
            freed += size
            items.append(InboxPurgeItem(
                rel_path=f.rel_path, file_name=f.file_name, category=f.category,
                size_bytes=f.size_bytes, status="deleted", reason=reason,
            ))
        except Exception as exc:  # noqa: BLE001 — отчёт по каждому файлу
            failed += 1
            items.append(InboxPurgeItem(
                rel_path=f.rel_path, file_name=f.file_name, category=f.category,
                size_bytes=f.size_bytes, status="error", reason=str(exc),
            ))

    library_import.cleanup_empty_dirs()
    db.add(AuditLog(
        entity_type="library", field_name="inbox_purge",
        new_value=f"{deleted} files, {freed} bytes", changed_by_id=admin.id,
    ))
    await db.commit()
    return InboxPurgeResult(deleted=deleted, failed=failed, freed_bytes=freed, items=items)

@router.delete("/documents/{doc_id}", status_code=204)
async def archive_document(
    doc_id: int,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    doc = await _doc_or_404(db, doc_id)
    doc.is_archived = True
    doc.updated_at = utcnow()
    db.add(AuditLog(
        entity_type="document", entity_id=doc.id, field_name="is_archived",
        old_value="False", new_value="True", changed_by_id=admin.id,
    ))
    await db.commit()


@router.post("/documents/{doc_id}/restore", response_model=DocumentOut)
async def restore_document(
    doc_id: int,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    doc = await _doc_or_404(db, doc_id)
    doc.is_archived = False
    doc.updated_at = utcnow()
    db.add(AuditLog(
        entity_type="document", entity_id=doc.id, field_name="is_archived",
        old_value="True", new_value="False", changed_by_id=admin.id,
    ))
    await db.commit()
    await db.refresh(doc)
    return DocumentOut.model_validate(doc)