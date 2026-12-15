from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_admin
from app.database import get_db
from app.models import AuditLog, InventoryLine, InventorySession, Package, Transaction, User
from app.schemas import (
    InventoryCloseRequest, InventoryCloseResult, InventoryCountRequest,
    InventoryLineOut, InventorySessionCreate, InventorySessionDetail,
    InventorySessionListItem, InventorySessionOut,
)

router = APIRouter(prefix="/inventory", tags=["inventory"])


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _scope_clause(scope: str):
    return or_(
        Package.location == scope,
        Package.location.startswith(scope + "-", autoescape=True),
    )


def _expected(line: InventoryLine) -> Decimal:
    return Decimal(line.expected_amount if line.expected_amount is not None else 0)


def _is_discrepancy(line: InventoryLine) -> bool:
    return line.counted_amount is not None and Decimal(line.counted_amount) != _expected(line)


def _line_out(line: InventoryLine) -> InventoryLineOut:
    p = line.package
    nom = p.nomenclature if p else None
    return InventoryLineOut(
        id=line.id,
        package_id=line.package_id,
        expected_amount=line.expected_amount,
        counted_amount=line.counted_amount,
        counted_at=line.counted_at,
        package_code=f"PKG-{p.id:05d}" if p else None,
        nomenclature_name=nom.name if nom else None,
        unit=nom.unit if nom else None,
        tracking_mode=nom.tracking_mode if nom else None,
        location=p.location if p else None,
        current_amount=p.current_amount if p else None,
    )


def _detail(s: InventorySession) -> InventorySessionDetail:
    return InventorySessionDetail(
        id=s.id, scope=s.scope, status=s.status, note=s.note,
        started_at=s.started_at, closed_at=s.closed_at,
        lines=[_line_out(l) for l in sorted(s.lines, key=lambda x: x.package_id)],
    )


async def _session_or_404(db: AsyncSession, session_id: int) -> InventorySession:
    s = await db.get(InventorySession, session_id)
    if s is None:
        raise HTTPException(status_code=404, detail="Inventory session not found")
    return s


@router.post("/sessions", response_model=InventorySessionDetail, status_code=201)
async def open_session(
    payload: InventorySessionCreate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Открывает сессию сверки по области адресов и снимает ожидаемые остатки."""
    scope = payload.scope.strip().upper()
    dup = await db.scalar(
        select(InventorySession).where(
            InventorySession.scope == scope, InventorySession.status == "open"
        )
    )
    if dup is not None:
        raise HTTPException(status_code=409, detail=f"An open session already exists for {scope} (#{dup.id})")

    pkgs = (await db.execute(
        select(Package).where(_scope_clause(scope)).order_by(Package.id)
    )).scalars().all()
    if not pkgs:
        raise HTTPException(status_code=400, detail="No packages found at this scope")

    s = InventorySession(scope=scope, status="open", note=payload.note, started_by_id=admin.id)
    db.add(s)
    await db.flush()
    for p in pkgs:
        db.add(InventoryLine(session_id=s.id, package_id=p.id, expected_amount=p.current_amount))
    await db.commit()
    await db.refresh(s)
    return _detail(s)


@router.get("/sessions", response_model=list[InventorySessionListItem])
async def list_sessions(
    status: str | None = Query(default=None, description="open | closed | cancelled"),
    limit: int = Query(default=50, le=200),
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    stmt = select(InventorySession)
    if status:
        stmt = stmt.where(InventorySession.status == status)
    rows = (await db.execute(
        stmt.order_by(InventorySession.started_at.desc(), InventorySession.id.desc())
        .limit(limit).offset(offset)
    )).scalars().all()
    return [
        InventorySessionListItem(
            id=s.id, scope=s.scope, status=s.status, note=s.note,
            started_at=s.started_at, closed_at=s.closed_at,
            lines_total=len(s.lines),
            counted=sum(1 for l in s.lines if l.counted_amount is not None),
            discrepancies=sum(1 for l in s.lines if _is_discrepancy(l)),
        )
        for s in rows
    ]


@router.get("/sessions/{session_id}", response_model=InventorySessionDetail)
async def get_session(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    return _detail(await _session_or_404(db, session_id))


@router.post("/sessions/{session_id}/count", response_model=InventorySessionDetail)
async def count_package(
    session_id: int,
    payload: InventoryCountRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    s = await _session_or_404(db, session_id)
    if s.status != "open":
        raise HTTPException(status_code=409, detail="Session is not open")

    line = await db.scalar(
        select(InventoryLine).where(
            InventoryLine.session_id == s.id,
            InventoryLine.package_id == payload.package_id,
        )
    )
    if line is None:
        raise HTTPException(status_code=404, detail="Package is not part of this session")

    pkg = await db.get(Package, payload.package_id)
    mode = pkg.nomenclature.tracking_mode if pkg and pkg.nomenclature else "free"
    if mode == "per_unit" and payload.counted_amount % 1 != 0:
        raise HTTPException(status_code=400, detail="counted_amount must be a whole number for per-unit items")

    line.counted_amount = payload.counted_amount
    line.counted_by_id = user.id
    line.counted_at = utcnow()
    await db.commit()
    await db.refresh(s)
    return _detail(s)


@router.post("/sessions/{session_id}/close", response_model=InventoryCloseResult)
async def close_session(
    session_id: int,
    payload: InventoryCloseRequest,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Закрывает сессию: расхождения превращаются в коррекции + аудит с причиной."""
    s = await _session_or_404(db, session_id)
    if s.status != "open":
        raise HTTPException(status_code=409, detail="Session is not open")

    applied = skipped = 0
    reason = f"Inventory #{s.id}: {payload.reason}"

    for line in s.lines:
        if line.counted_amount is None:
            if not payload.apply_missing_as_zero:
                skipped += 1
                continue
            line.counted_amount = Decimal("0")
            line.counted_by_id = admin.id
            line.counted_at = utcnow()

        counted = Decimal(line.counted_amount)
        if counted == _expected(line):
            continue

        pkg = line.package
        pkg.current_amount = counted
        db.add(Transaction(
            package_id=pkg.id, user_id=admin.id, type="correction",
            amount=counted, comment=reason,
        ))
        db.add(AuditLog(
            entity_type="package", entity_id=pkg.id, field_name="current_amount",
            old_value=str(line.expected_amount), new_value=str(counted),
            changed_by_id=admin.id, reason=reason,
        ))
        applied += 1

    s.status = "closed"
    s.closed_by_id = admin.id
    s.closed_at = utcnow()
    await db.commit()
    return InventoryCloseResult(
        session_id=s.id, status=s.status, corrections_applied=applied, skipped=skipped,
    )


@router.post("/sessions/{session_id}/cancel", response_model=InventorySessionOut)
async def cancel_session(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    s = await _session_or_404(db, session_id)
    if s.status != "open":
        raise HTTPException(status_code=409, detail="Session is not open")
    s.status = "cancelled"
    s.closed_by_id = admin.id
    s.closed_at = utcnow()
    await db.commit()
    await db.refresh(s)
    return InventorySessionOut.model_validate(s)