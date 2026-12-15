"""Каталог расходников лаборатории. Идемпотентный импорт по external_id (№ с сайта).

Запуск: python -m app.seed_catalog [--dry-run]
Упаковки НЕ создаются: остатки с сайта выводятся справочно для первичной приёмки.
"""
import asyncio
import sys
from collections import defaultdict
from decimal import Decimal

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import SessionLocal
from app.models import Location, Nomenclature
from app.services.codes import generate_nomenclature_code
from app.seed_locations import seed_locations

# ext, category, name, manufacturer, pack, unit, stock, group, group_min, description
ROWS: list[tuple] = [
    ("4",  "Flasks", "Cell culture flask T25 — Eppendorf", "Eppendorf", 8, "pcs", 80, "flask-t25", 20, "25cm2, adhesive, filter"),
    ("3",  "Flasks", "Cell culture flask T25 — NEST", "NEST", 10, "pcs", 150, "flask-t25", 20, "25cm2, adhesive, filter"),
    ("1",  "Flasks", "Cell culture flask T75 — NEST", "NEST", 5, "pcs", 130, "flask-t75", 20, "75cm2, adhesive, filter"),
    ("2",  "Flasks", "Cell culture flask T75 — Sarsdest", "Sarsdest", 5, "pcs", 100, "flask-t75", 20, "75cm2, adhesive, filter"),
    ("33", "Strainers", "Cell strainer 70 um — Falcon", "Falcon", 50, "pcs", 250, "strainer-70", 0, ""),
    ("48", "Microtubes", "Microtube 5 ml — Минимед", "Минимед", 200, "pcs", 800, "microtube-5", 0, ""),
    ("24", "Microtubes", "Microtube 1.5 mL — dia-m", "dia-m", 1000, "pcs", 2000, "microtube-1.5", 1000, "TR safe tube"),
    ("12", "Microtubes", "Microtube 1.5 mL — SPL", "SPL", 250, "pcs", 5000, "microtube-1.5", 1000, ""),
    ("13", "Microtubes", "Microtube 1.5 mL — Unknown", "Unknown", 500, "pcs", 1000, "microtube-1.5", 1000, ""),
    ("14", "Microtubes", "Microtube 2 mL — Accumax", "Accumax", 500, "pcs", 2000, "microtube-2", 500, "Triangle bottom"),
    ("15", "Microtubes", "Microtube 2 mL — Unknown, triangle bottom", "Unknown", 500, "pcs", 0, "microtube-2", 500, "Triangle bottom"),
    ("16", "Microtubes", "Microtube 2 mL — Unknown, round bottom", "Unknown", 500, "pcs", 1000, "microtube-2", 500, "Round bottom"),
    ("47", "Petri dishes", "Petri dish 120 mm — Минимед", "Минимед", 10, "pcs", 100, "petri-120", 0, ""),
    ("41", "Petri dishes", "Petri dish 35 mm — Минимед", "Минимед", 10, "pcs", 100, "petri-35", 0, ""),
    ("37", "Petri dishes", "Petri dish 60 mm — Минимед", "Минимед", 26, "pcs", 260, "petri-60", 0, ""),
    ("26", "Petri dishes", "Petri dish 60 mm — Перинт", "Перинт", 1, "pcs", 100, "petri-60", 0, ""),
    ("43", "Petri dishes", "Petri dish 90 mm — Минимед", "Минимед", 10, "pcs", 90, "petri-90", 0, ""),
    ("10", "Serological pipettes", "Serological pipette 25 mL — NEST", "NEST", 200, "pcs", 400, "sero-25", 200, ""),
    ("11", "Serological pipettes", "Serological pipette 5 mL — Unknown", "Unknown", 50, "pcs", 200, "sero-5", 50, ""),
    ("22", "Syringes", "Syringe 10 mL — SFM", "SFM", 1, "pcs", 168, "syringe-10", 20, ""),
    ("23", "Syringes", "Syringe 5 mL — SFM", "SFM", 1, "pcs", 102, "syringe-5", 20, ""),
    ("38", "Tips", "Tips 10 uL — Biofil", "Biofil", 1000, "pcs", 2000, "tips-10", 0, "не подходят под пипетку в 044/002"),
    ("40", "Tips", "Tips 100 uL — Biofil", "Biofil", 1000, "pcs", 0, "tips-100", 0, ""),
    ("36", "Tips", "Tips 1000 uL — Biofil", "Biofil", 1000, "pcs", 3000, "tips-1000", 1000, "На сайте указано '1000 ml' — опечатка, нормализовано до 1000 uL"),
    ("21", "Tips", "Tips 1000 uL — GenFollower", "GenFollower", 1000, "pcs", 6000, "tips-1000", 1000, ""),
    ("59", "Tips", "Tips 200 uL — Сибакадемтехнологии", "Сибакадемтехнологии", 1000, "pcs", 13000, "tips-200", 1000, ""),
    ("8",  "Well plates", "Well plate 24-wells — NEST", "NEST", 10, "pcs", 13, "plate-24", 10, "24-well plate, transparent, adhesive, with lid"),
    ("9",  "Well plates", "Well plate 48-wells — Biologix", "Biologix", 1, "pcs", 50, "plate-48", 0, "48-well plate, transparent, adhesive, with lid"),
    ("5",  "Well plates", "Well plate 48-wells — Eppendorf", "Eppendorf", 1, "pcs", 29, "plate-48", 0, "48-well plate, transparent, adhesive, with lid"),
    ("6",  "Well plates", "Well plate 6-wells — NEST (1 pc)", "NEST", 1, "pcs", 55, "plate-6", 0, "6-well plate, transparent, adhesive, with lid"),
    ("7",  "Well plates", "Well plate 6-wells — NEST (10 pcs)", "NEST", 10, "pcs", 30, "plate-6", 0, "6-well plate, transparent, adhesive, with lid"),
    ("50", "Well plates", "Well plate 96 wells transparent — Минимед", "Минимед", 1, "pcs", 94, "plate-96-transp", 0, ""),
    ("34", "Well plates", "Well plate 96 wells WHITE — SPL", "SPL", 1, "pcs", 150, "plate-96-white", 0, "96-wells, white bottom, non treated"),
    ("25", "Well plates", "Well plate 96-wells UV-transp — Corning", "Corning", 1, "pcs", 37, "plate-96-uv", 0, "96-wells, UV-transparent"),
    ("39", "PPE", "Бахилы синие — Элегрин", "Элегрин", 50, "pair", 1000, "shoe-covers", 0, "количество в парах"),
    ("52", "Reagent reservoirs", "Ванночка для дозаторов 30 ml — Минимед", "Минимед", 15, "pcs", 15, "reservoir-30", 0, "в клеточной"),
    ("53", "Reagent reservoirs", "Ванночка для дозаторов 60 ml — Минимед", "Минимед", 5, "pcs", 5, "reservoir-60", 0, "в клеточной"),
    ("35", "Reagent reservoirs", "Ванночка для пипеток 50 мл — Русмедбио", "Русмедбио", 1, "pcs", 239, "reservoir-50", 0, "индивидуальная упаковка"),
    ("46", "Bottles", "Бутылка квадратная 50 ml — Минимед", "Минимед", 10, "pcs", 9, "bottle-50", 0, "емкость для общелабораторного применения"),
    ("42", "Serological pipettes", "Пипетка серологическая 10 ml — Biofil", "Biofil", 200, "pcs", 600, "sero-10-biofil", 0, "в клеточной, на -80 холодильнике"),
    ("45", "Serological pipettes", "Пипетка серологическая 100 ml — Biofil", "Biofil", 50, "pcs", 50, "sero-100-biofil", 0, "в клеточной, на -80 холодильнике"),
    ("44", "Serological pipettes", "Пипетка серологическая 5 ml — Biofil", "Biofil", 200, "pcs", 600, "sero-5-biofil", 0, "в клеточной, на -80 холодильнике"),
    ("17", "Falcon tubes", "Пробирка Falcon 15 mL — FDCELL", "FDCELL", 25, "pcs", 0, "falcon-15", 25, "Steril, red cap"),
    ("18", "Falcon tubes", "Пробирка Falcon 15 mL — Unknown, orange cap", "Unknown", 25, "pcs", 0, "falcon-15", 25, "Steril, orange cap, individual pack"),
    ("19", "Falcon tubes", "Пробирка Falcon 15 ml — Biofil", "Biofil", 25, "pcs", 0, "falcon-15", 25, "Steril, light green-blue cap"),
    ("49", "Falcon tubes", "Пробирка Falcon 50 mL — Biofil", "Biofil", 25, "pcs", 900, "falcon-50", 25, "Steril, green cap"),
    ("20", "Falcon tubes", "Пробирка Falcon 50 mL — SPL", "SPL", 25, "pcs", 550, "falcon-50", 25, "Steril, green cap"),
    ("29", "Cover glass", "Стекло покровное 18х18х0.17 мм — Минимед", "Минимед", 1000, "pcs", 4000, "coverglass-18", 0, ""),
    ("31", "Cover glass", "Стекло покровное 21х24х0.45 мм — Минимед", "Минимед", 100, "pcs", 300, "coverglass-21", 0, ""),
    ("30", "Cover glass", "Стекло покровное 24х24х0.17 мм — Минимед", "Минимед", 100, "pcs", 100, "coverglass-24", 0, ""),
    ("32", "Cover glass", "Стекло покровное 24х40х0.17 мм — Минимед", "Минимед", 500, "pcs", 1500, "coverglass-2440", 0, ""),
    ("28", "Slides", "Стекло предметное 26х76х2 мм — Минимед", "Минимед", 20, "pcs", 2500, "slide-2676", 0, ""),
    ("27", "Racks", "Штатив для криопробирок 100 гнезд 2 мл — Минимед", "Минимед", 1, "pcs", 10, "rack-100", 0, ""),
]


def _group_winners() -> dict[str, str]:
    """Минимум сайта задан на группу; в нашей модели min_stock — на позицию.
    Правило: минимум получает вариант с наибольшим остатком (при равенстве — первый)."""
    best: dict[str, tuple[int, str]] = {}
    for ext, _cat, _name, _m, _p, _u, stock, group, gmin, _d in ROWS:
        if gmin <= 0:
            continue
        if group not in best or stock > best[group][0]:
            best[group] = (stock, ext)
    return {g: ext for g, (_s, ext) in best.items()}


async def seed_catalog(db: AsyncSession, dry_run: bool = False) -> dict:
    winners = _group_winners()
    await seed_locations(db)
    existing = set((await db.execute(select(Nomenclature.external_id))).scalars().all())
    created = skipped = 0

    for ext, category, name, manufacturer, pack, unit, stock, group, gmin, desc in ROWS:
        if ext in existing:
            skipped += 1
            continue
        min_stock = Decimal(str(gmin)) if winners.get(group) == ext else Decimal("0")
        head = name.split(" — ")[0]
        synonyms = [s for s in [manufacturer, category, head, desc] if s]

        if not dry_run:
            seq = await db.scalar(text("SELECT nextval('nomenclature_code_seq')"))
            db.add(Nomenclature(
                name=name,
                synonyms=synonyms,
                unit=unit,
                category=category,
                tracking_mode="per_unit",
                min_stock=min_stock,
                manufacturer=manufacturer,
                description=desc or None,
                pack_size=Decimal(str(pack)),
                external_id=ext,
                nomenclature_code=generate_nomenclature_code(int(seq)),
            ))
        created += 1

    if not dry_run:
        await db.commit()
    return {"created": created, "skipped": skipped, "total_rows": len(ROWS)}

REAL_LOCATIONS = [
    ("S041-R01", 5, False), ("S041-R02", 5, False), ("S041-R03", 5, False),
    ("S041-A01", 5, True), ("S041-A02", 5, True), ("S041-A03", 5, True),
    ("S041-B01", 5, True), ("S041-C03", 5, True),
    ("L002-C01", 5, True), ("L002-T01", 1, False), ("L002-T02", 1, False),
    ("L002-RF01", 4, False), ("L002-FZ01", 4, False),
    ("C001-RF01", 4, False), ("C001-T01", 1, False),
    ("W103-C01", 5, False),
]


async def seed_locations(db: AsyncSession) -> int:
    """Идемпотентно добавляет реальные адреса лаборатории."""
    created = 0
    for code, shelves, sections in REAL_LOCATIONS:
        exists = await db.scalar(select(Location).where(Location.code == code))
        if exists is None:
            db.add(Location(code=code, shelf_count=shelves, has_sections=sections))
            created += 1
    await db.commit()
    return created

async def main() -> None:
    dry = "--dry-run" in sys.argv
    async with SessionLocal() as db:
        result = await seed_catalog(db, dry_run=dry)
    print(f"Catalog seed: {result}")
    print("Остатки сайта (справочно, упаковки НЕ созданы):")
    for ext, _c, name, _m, pack, unit, stock, _g, _gm, _d in ROWS:
        print(f"  №{ext:>3}  {name:<55} pack={pack:<5} stock={stock} {unit}")


if __name__ == "__main__":
    asyncio.run(main())