"""Наполнение боевой БД реальным каталогом расходников.

Демо-данные живут в seed_demo.py и используются только демо-контуром.
Флаг --if-empty сохранён для совместимости с docker-compose.
"""
import argparse
import asyncio

from sqlalchemy import func, select

from app.database import SessionLocal
from app.models import Nomenclature
from app.seed_catalog import seed_catalog


async def seed(if_empty: bool = True) -> None:
    async with SessionLocal() as db:
        if if_empty:
            count = await db.scalar(select(func.count()).select_from(Nomenclature))
            if count and count > 0:
                print("Database is not empty — skipping seed.")
                return
        result = await seed_catalog(db)
    print(f"Catalog seed: {result}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--if-empty", action="store_true",
                        help="совместимость с docker-compose (поведение по умолчанию)")
    parser.add_argument("--force", action="store_true",
                        help="запустить и на непустой БД (идемпотентно по external_id)")
    args = parser.parse_args()
    asyncio.run(seed(if_empty=not args.force))