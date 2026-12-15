from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_admin
from app.database import get_db
from app.models import Location, Package, User
from app.schemas import LocationDirCreate, LocationDirOut, LocationDirUpdate, MapLocation

router = APIRouter(prefix="/locations", tags=["locations"])

# Число полок по умолчанию по типу мебели
DEFAULT_SHELVES = {"C": 5, "R": 5, "T": 1, "D": 1, "F": 2, "RF": 4, "FZ": 4, "B": 1}
#---------------------------------------------------------------------------

def furniture_type_of(code: str) -> str:
    parts = code.split("-")
    furn = parts[1] if len(parts) > 1 else ""
    return "".join(ch for ch in furn if not ch.isdigit())


@router.get("", response_model=list[LocationDirOut])
async def list_locations(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    rows = (await db.execute(select(Location).order_by(Location.code))).scalars().all()
    pkg_rows = (await db.execute(
        select(Package.location, func.count(Package.id))
        .where(Package.location.isnot(None))
        .group_by(Package.location)
    )).all()
    counts = {loc: int(cnt) for loc, cnt in pkg_rows}

    out = []
    for r in rows:
        total = sum(
            cnt for loc, cnt in counts.items()
            if loc == r.code or loc.startswith(r.code + "-")
        )
        out.append(LocationDirOut(
            id=r.id, code=r.code, shelf_count=r.shelf_count,
            has_sections=r.has_sections, note=r.note,
            created_at=r.created_at, package_count=total,
        ))
    return out


@router.get("/summary")
async def locations_summary(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    stmt = (
        select(Package.location, func.count(Package.id))
        .where(Package.location.isnot(None))
        .group_by(Package.location)
        .order_by(Package.location)
    )
    rows = (await db.execute(stmt)).all()
    return [{"location": loc, "package_count": int(cnt)} for loc, cnt in rows]


@router.get("/map", response_model=list[MapLocation])
async def locations_map(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Карта хранения: справочник мест + фактическая заполненность полок.
    Показывает и пустые полки (из справочника)."""
    dir_rows = (await db.execute(select(Location).order_by(Location.code))).scalars().all()
    pkg_rows = (await db.execute(
        select(Package.location, func.count(Package.id))
        .where(Package.location.isnot(None))
        .group_by(Package.location)
    )).all()
    counts = {loc: int(cnt) for loc, cnt in pkg_rows}

    def shelves_for(code: str, shelf_count: int) -> list[dict]:
        def count(shelf: str) -> int:
            prefix = f"{code}-{shelf}"
            return sum(
                cnt for loc, cnt in counts.items()
                if loc == prefix or loc.startswith(prefix + "-")
            )
        out = [
            {"shelf": f"{i:02d}", "package_count": count(f"{i:02d}")}
            for i in range(1, shelf_count + 1)
        ]
        zero = count("00")
        if zero:
            out.insert(0, {"shelf": "00", "package_count": zero})
        return out

    result: list[dict] = []
    seen: set[str] = set()
    for d in dir_rows:
        parts = d.code.split("-")
        result.append({
            "code": d.code,
            "room": parts[0],
            "furniture": parts[1] if len(parts) > 1 else "",
            "shelf_count": d.shelf_count,
            "has_sections": d.has_sections,
            "note": d.note,
            "in_directory": True,
            "shelves": shelves_for(d.code, d.shelf_count),
        })
        seen.add(d.code)

    # Мебель, где есть упаковки, но её нет в справочнике
    orphans: set[str] = set()
    for loc in counts:
        parts = loc.split("-")
        if len(parts) >= 2:
            fcode = f"{parts[0]}-{parts[1]}"
            if fcode not in seen:
                orphans.add(fcode)
    for fcode in sorted(orphans):
        parts = fcode.split("-")
        max_shelf = 1
        for loc in counts:
            if loc == fcode or loc.startswith(fcode + "-"):
                seg = loc.split("-")
                if len(seg) >= 3 and seg[2].isdigit():
                    max_shelf = max(max_shelf, int(seg[2]))
        result.append({
            "code": fcode,
            "room": parts[0],
            "furniture": parts[1],
            "shelf_count": max_shelf,
            "has_sections": False,
            "note": None,
            "in_directory": False,
            "shelves": shelves_for(fcode, max_shelf),
        })

    result.sort(key=lambda x: x["code"])
    return result


@router.post("", response_model=LocationDirOut, status_code=201)
async def create_location(
    payload: LocationDirCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    code = payload.code.strip().upper()
    existing = await db.scalar(select(Location).where(Location.code == code))
    if existing is not None:
        raise HTTPException(status_code=409, detail="Location already exists")
    shelf_count = payload.shelf_count
    if shelf_count is None:
        shelf_count = DEFAULT_SHELVES.get(furniture_type_of(code), 1)
    loc = Location(code=code, shelf_count=shelf_count, has_sections=payload.has_sections, note=payload.note)
    db.add(loc)
    await db.commit()
    await db.refresh(loc)
    return LocationDirOut.model_validate(loc)


@router.put("/{code}", response_model=LocationDirOut)
async def update_location(
    code: str,
    payload: LocationDirUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    loc = await db.scalar(select(Location).where(Location.code == code))
    if loc is None:
        raise HTTPException(status_code=404, detail="Location not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(loc, field, value)
    await db.commit()
    await db.refresh(loc)
    return LocationDirOut.model_validate(loc)


@router.delete("/{code}", status_code=204)
async def delete_location(
    code: str,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    loc = await db.scalar(select(Location).where(Location.code == code))
    if loc is None:
        raise HTTPException(status_code=404, detail="Location not found")
    cnt = await db.scalar(
        select(func.count()).select_from(Package).where(
            or_(Package.location == code, Package.location.startswith(code + "-", autoescape=True))
        )
    )
    if cnt:
        raise HTTPException(status_code=409, detail="Location has packages; move them first")
    await db.delete(loc)
    await db.commit()