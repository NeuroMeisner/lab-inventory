from decimal import Decimal

from sqlalchemy import func, select

from app.models import Nomenclature
from app.seed_catalog import ROWS, seed_catalog


async def test_seed_creates_all_rows(dbs):
    result = await seed_catalog(dbs)
    assert result["created"] == len(ROWS)
    assert result["skipped"] == 0
    count = await dbs.scalar(select(func.count()).select_from(Nomenclature))
    assert count == len(ROWS)


async def test_seed_is_idempotent(dbs):
    await seed_catalog(dbs)
    second = await seed_catalog(dbs)
    assert second["created"] == 0
    assert second["skipped"] == len(ROWS)


async def test_codes_are_unique_and_fields_filled(dbs):
    await seed_catalog(dbs)
    rows = (await dbs.execute(select(Nomenclature))).scalars().all()
    codes = [r.nomenclature_code for r in rows]
    assert len(set(codes)) == len(codes)
    assert all(r.tracking_mode == "per_unit" for r in rows)
    assert all(r.pack_size and r.pack_size > 0 for r in rows)
    assert all(r.manufacturer for r in rows)


async def test_group_minimum_applied_once_per_group(dbs):
    await seed_catalog(dbs)
    rows = (await dbs.execute(select(Nomenclature))).scalars().all()
    with_min = [r for r in rows if r.min_stock > 0]
    # ровно по одному носителю минимума на группу с заданным минимумом
    groups = {g for _e, _c, _n, _m, _p, _u, _s, g, gm, _d in ROWS if gm > 0}
    assert len(with_min) == len(groups)


async def test_dry_run_writes_nothing(dbs):
    result = await seed_catalog(dbs, dry_run=True)
    assert result["created"] == len(ROWS)
    count = await dbs.scalar(select(func.count()).select_from(Nomenclature))
    assert count == 0