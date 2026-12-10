"""Наполнение ДЕМО-контура (lab_demo) показательными данными.

Только для демо-базы. Запускается сервисом migrate-demo.
Полный сброс демо: python seed_demo.py --reset

Скрипт идемпотентен: при повторном запуске пропускает уже созданные сущности.
"""
import argparse
import asyncio
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import SessionLocal
from app.models import Grant, Nomenclature, Package, PurchaseOrder, Transaction, User
from app.seed_catalog import seed_catalog
from app.services.codes import build_datamatrix_content, generate_nomenclature_code

NOW = datetime.now(timezone.utc)

EXTRA = [
    ("demo-ethanol", "Solvents", "Ethanol 96%", "Sigma-Aldrich", 1000, "mL", "by_measure", Decimal("1000"), "Этанол 96%, для фиксации"),
    ("demo-acetone", "Solvents", "Acetone, analytical grade", "Химмед", 500, "mL", "by_measure", Decimal("500"), "Ацетон, ч.д.а."),
    ("demo-gloves", "PPE", "Nitrile gloves, size M", "NitriMax", 100, "pcs", "per_unit", Decimal("20"), "Нитриловые перчатки, размер M"),
]


async def reset_demo(db: AsyncSession) -> None:
    await db.execute(text(
        "TRUNCATE transactions, packages, purchase_orders, nomenclature, "
        "grants, users, audit_log, account_link_codes, link_attempts "
        "RESTART IDENTITY CASCADE"
    ))
    await db.commit()


async def _code(db: AsyncSession) -> str:
    seq = await db.scalar(text("SELECT nextval('nomenclature_code_seq')"))
    return generate_nomenclature_code(int(seq))


async def _pkg(db, nom, *, nominal, current, zone, location, placement,
               batch=None, expiry=None, opened_by=None, reserved_by=None,
               grant=None, creator=None, age_days=10):
    p = Package(
        nomenclature_id=nom.id,
        batch_number=batch,
        nominal_amount=Decimal(str(nominal)),
        current_amount=Decimal(str(current)),
        expiry_date=expiry,
        zone=zone,
        location=location,
        placement_status=placement,
        grant_id=grant.id if grant else None,
        created_by_id=creator.id if creator else None,
        opened_by_id=opened_by.id if opened_by else None,
        opened_at=NOW - timedelta(days=age_days - 1) if opened_by else None,
        reserved_by_id=reserved_by.id if reserved_by else None,
        reserved_until=NOW + timedelta(days=2) if reserved_by else None,
        label_printed=True,
        datamatrix_code=f"tmp-{uuid.uuid4().hex}",
        created_at=NOW - timedelta(days=age_days),
    )
    db.add(p)
    await db.flush()
    p.datamatrix_code = build_datamatrix_content(nom.nomenclature_code, batch, expiry, p.id)
    return p


def _tx(db, pkg, kind, *, user=None, grant=None, amount=None,
        frm=None, to=None, days_ago=5, comment=None):
    db.add(Transaction(
        package_id=pkg.id,
        user_id=user.id if user else None,
        grant_id=grant.id if grant else None,
        type=kind,
        amount=Decimal(str(amount)) if amount is not None else None,
        from_location=frm,
        to_location=to,
        timestamp=NOW - timedelta(days=days_ago),
        comment=comment,
    ))


async def seed_demo(db: AsyncSession) -> dict:
    # Импортируем каталог (идемпотентно)
    await seed_catalog(db)

    # Создаём гранты (если не существуют)
    g1 = await db.scalar(select(Grant).where(Grant.code == "DEMO-G-01"))
    if g1 is None:
        g1 = Grant(code="DEMO-G-01", manager_name="Иванов И.И.", expiry_date=date.today() + timedelta(days=365))
        db.add(g1)
        await db.flush()

    g2 = await db.scalar(select(Grant).where(Grant.code == "DEMO-G-02"))
    if g2 is None:
        g2 = Grant(code="DEMO-G-02", manager_name="Петрова А.С.", expiry_date=date.today() + timedelta(days=180))
        db.add(g2)
        await db.flush()

    # Создаём пользователей (если не существуют)
    admin = await db.scalar(select(User).where(User.google_email == "admin@lab.test"))
    if admin is None:
        admin = User(google_email="admin@lab.test", full_name="Lab Admin", role="admin")
        db.add(admin)

    s1 = await db.scalar(select(User).where(User.google_email == "demo.staff1@lab.test"))
    if s1 is None:
        s1 = User(google_email="demo.staff1@lab.test", full_name="Демо Сотрудник 1", role="user", default_grant_id=g1.id)
        db.add(s1)

    s2 = await db.scalar(select(User).where(User.google_email == "demo.staff2@lab.test"))
    if s2 is None:
        s2 = User(google_email="demo.staff2@lab.test", full_name="Демо Сотрудник 2", role="user", default_grant_id=g2.id)
        db.add(s2)

    await db.flush()

    # Добавляем расширенные номенклатуры (если не существуют)
    for ext, cat, name, man, pack, unit, mode, mins, desc in EXTRA:
        existing = await db.scalar(select(Nomenclature).where(Nomenclature.external_id == ext))
        if existing is None:
            db.add(Nomenclature(
                name=name, synonyms=[man, cat, desc], unit=unit, category=cat,
                tracking_mode=mode, min_stock=mins, manufacturer=man, description=desc,
                pack_size=Decimal(str(pack)), external_id=ext, nomenclature_code=await _code(db),
            ))
    await db.flush()

    # Получаем все номенклатуры
    noms = {n.external_id: n for n in (await db.execute(select(Nomenclature))).scalars().all()}

    # Проверяем, есть ли уже упаковки (если есть — пропускаем создание демо-данных)
    pkg_count = await db.scalar(select(func.count()).select_from(Package).where(Package.created_by_id == admin.id))
    if pkg_count and pkg_count > 0:
        print("Demo packages already exist — skipping package creation.")
        return {
            "grants": 2,
            "users": 3,
            "nomenclature_extra": len(EXTRA),
            "packages": "already exist",
        }

    # Создаём упаковки
    eth = await _pkg(db, noms["demo-ethanol"], nominal=1000, current=350, zone="in_use",
                     location="L002-T01-01", placement="placed", batch="ETH-2401",
                     expiry=date.today() + timedelta(days=300), opened_by=s1, grant=g1, creator=admin, age_days=12)
    ace = await _pkg(db, noms["demo-acetone"], nominal=500, current=500, zone="storage",
                     location="S041-A02-03", placement="placed", batch="ACE-2312",
                     expiry=date.today() + timedelta(days=500), grant=g2, creator=admin, age_days=20)
    glv = await _pkg(db, noms["demo-gloves"], nominal=100, current=12, zone="in_use",
                     location="W103-C01-00", placement="placed", batch="GLV-M-07",
                     opened_by=s2, grant=g2, creator=admin, age_days=15)
    t200 = await _pkg(db, noms["59"], nominal=1000, current=1000, zone="storage",
                      location="S041-B01-01", placement="placed", batch="T200-11", creator=admin, age_days=8)
    t1000 = await _pkg(db, noms["21"], nominal=1000, current=400, zone="in_use",
                       location="L002-T02-00", placement="placed", batch="T1000-04",
                       opened_by=s1, grant=g1, creator=admin, age_days=9)
    f50 = await _pkg(db, noms["49"], nominal=25, current=25, zone="storage",
                     location="S041-A01-02", placement="placed", batch="F50-22", creator=admin, age_days=6)
    f15 = await _pkg(db, noms["17"], nominal=25, current=0, zone="in_use",
                     location="C001-T01-00", placement="placed", batch="F15-03",
                     opened_by=s2, grant=g2, creator=admin, age_days=25)
    mt = await _pkg(db, noms["12"], nominal=250, current=250, zone="storage",
                    location=None, placement="pending", batch="MT15-09", creator=s1, age_days=1)
    wp = await _pkg(db, noms["8"], nominal=10, current=3, zone="in_use",
                    location="C001-T02-01", placement="placed", batch="WP24-05",
                    opened_by=s1, grant=g1, creator=admin, age_days=14)
    pd_expired = await _pkg(db, noms["43"], nominal=10, current=10, zone="storage",
                            location="S041-C03-01", placement="placed", batch="PD90-01",
                            expiry=date.today() - timedelta(days=3), creator=admin, age_days=60)
    fl = await _pkg(db, noms["1"], nominal=5, current=5, zone="storage",
                    location="S041-A03-00", placement="placed", batch="T75-08",
                    reserved_by=s1, creator=admin, age_days=4)
    sp = await _pkg(db, noms["10"], nominal=200, current=120, zone="in_use",
                    location="C001-T01-02", placement="placed", batch="SP25-02",
                    opened_by=s2, grant=g2, creator=admin, age_days=11)

    # Создаём транзакции
    for p, who, days in [(eth, admin, 12), (ace, admin, 20), (glv, admin, 15), (t200, admin, 8),
                         (t1000, admin, 9), (f50, admin, 6), (f15, admin, 25), (mt, s1, 1),
                         (wp, admin, 14), (pd_expired, admin, 60), (fl, admin, 4), (sp, admin, 11)]:
        _tx(db, p, "receive", user=who, amount=p.nominal_amount, to=p.location or "приёмка", days_ago=days)

    _tx(db, t1000, "move", user=s1, frm="S041-B01-00", to="L002-T02-00", days_ago=8)
    _tx(db, t1000, "open", user=s1, to="L002-T02-00", days_ago=8)
    _tx(db, t1000, "write_off", user=s1, grant=g1, amount=600, days_ago=3, comment="Демо: серии пипетирований")
    _tx(db, eth, "open", user=s1, to="L002-T01-01", days_ago=11)
    _tx(db, eth, "write_off", user=s1, grant=g1, amount=650, days_ago=2, comment="Демо: фиксация препаратов")
    _tx(db, glv, "write_off", user=s2, grant=g2, amount=88, days_ago=1, comment="Демо: расход за смену")
    _tx(db, f15, "write_off", user=s2, grant=g2, amount=25, days_ago=2, comment="Демо: упаковка израсходована")
    _tx(db, wp, "write_off", user=s1, grant=g1, amount=7, days_ago=4)
    _tx(db, sp, "write_off", user=s2, grant=g2, amount=80, days_ago=5)
    _tx(db, sp, "correction", user=admin, amount=120, days_ago=1,
        comment="Демо-коррекция: пересчёт после инвентаризации, причина — расхождение при сверке")

    # Создаём заказы
    db.add_all([
        PurchaseOrder(nomenclature_id=noms["17"].id, expected_quantity=Decimal("200"),
                      expected_date=date.today() + timedelta(days=14), supplier="LabSupply",
                      invoice_number="DEMO-INV-001", grant_id=g2.id, status="ordered", created_by_id=admin.id),
        PurchaseOrder(nomenclature_id=noms["demo-gloves"].id, expected_quantity=Decimal("500"),
                      expected_date=date.today() - timedelta(days=5), supplier="MedMarket",
                      invoice_number="DEMO-INV-002", grant_id=g2.id, status="received", created_by_id=admin.id),
        PurchaseOrder(name_temp="Демо: стерильные наконечники с фильтром 10 uL", expected_quantity=Decimal("1000"),
                      expected_date=date.today() + timedelta(days=30), status="cancelled", created_by_id=admin.id),
    ])

    await db.commit()
    return {
        "nomenclature": len(noms),
        "packages": 12,
        "grants": 2,
        "users": 3,
        "purchase_orders": 3,
    }


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reset", action="store_true", help="полностью очистить ДЕМО-базу перед наполнением")
    args = parser.parse_args()
    async with SessionLocal() as db:
        if args.reset:
            await reset_demo(db)
            print("Demo DB truncated.")
        result = await seed_demo(db)
    print(f"Demo seed: {result}")


if __name__ == "__main__":
    asyncio.run(main())