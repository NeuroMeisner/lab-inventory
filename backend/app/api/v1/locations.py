from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.database import get_db
from app.models import Package, User

router = APIRouter(prefix="/locations", tags=["locations"])


@router.get("/summary")
async def locations_summary(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Количество упаковок по каждому адресу — для карты хранения."""
    stmt = (
        select(Package.location, func.count(Package.id))
        .where(Package.location.isnot(None))
        .group_by(Package.location)
        .order_by(Package.location)
    )
    rows = (await db.execute(stmt)).all()
    return [{"location": loc, "package_count": int(cnt)} for loc, cnt in rows]