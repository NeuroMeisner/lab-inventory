"""Идемпотентное наполнение справочника мест реальными адресами лаборатории.

Запуск: python -m app.seed_locations
Работает в любом контуре (боевой / демо) — адрес берётся из DATABASE_URL контейнера.
"""
import asyncio

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import SessionLocal
from app.models import Location

# (адрес, число полок, есть секции A/B/C)
REAL_LOCATIONS: list[tuple[str, int, bool]] = [
    ("S041-R01", 5, False),
    ("S041-R02", 5, False),
    ("S041-R03", 5, False),
    ("S041-A01", 5, True),
    ("S041-A02", 5, True),
    ("S041-A03", 5, True),
    ("S041-B01", 5, True),
    ("S041-C03", 5, True),
    ("L002-C01", 5, True),
    ("L002-C02", 5, True),
    ("L002-T01", 2, False),
    ("L002-T02", 2, False),
    ("L002-RF01", 4, False),
    ("L002-FZ01", 4, False),
    ("C001-RF01", 4, False),
    ("C001-T01", 2, False),
    ("W103-C01", 5, False),
]


async def seed_locations(db: AsyncSession) -> int:
    created = 0
    for code, shelves, sections in REAL_LOCATIONS:
        exists = await db.scalar(select(Location).where(Location.code == code))
        if exists is None:
            db.add(Location(code=code, shelf_count=shelves, has_sections=sections))
            created += 1
    await db.commit()
    return created


async def main() -> None:
    async with SessionLocal() as db:
        created = await seed_locations(db)
        total = len((await db.execute(select(Location.code))).scalars().all())
    print(f"Locations seeded: +{created}, total {total}")


if __name__ == "__main__":
    asyncio.run(main())