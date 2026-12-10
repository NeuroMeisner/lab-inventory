Начинаю. Сначала дочитаю фронтенд-файлы, которые нужны для точных якорей (в приложении `router.py`, `search.py`, `ScanPage.tsx` пришли пустыми), затем выдам `agents.md` и реализацию.


Инструмент чтения файлов в этой сессии недоступен, поэтому точные якоря для фронтенда дам после того, как вы пришлёте пару файлов (список в конце). Сначала — два готовых результата: **полный `agents.md`** и **бэкенд-фильтр `location_prefix`** (для него у меня есть полное содержимое `packages.py`).

---

## 1. `agents.md` (создайте в корне репозитория)

```markdown
# AGENTS.md — Lab Inventory System

Контекст для ИИ-ассистентов, продолжающих работу с репозиторием. Читать ПЕРЕД внесением изменений.

## 1. Назначение

Безкладовщиковский учёт лабораторных расходников: поиск, сканирование (QR локаций / DataMatrix упаковок), списание, вскрытие, перемещение, резерв, приёмка, остатки, просрочка, отчёты по грантам. Пользователи — сотрудники лаборатории, с телефонов (PWA).

## 2. Стек

- **Бэкенд:** FastAPI + SQLAlchemy 2.0 (async, asyncpg) + Alembic + PyJWT. Python 3.14.
- **Фронтенд:** React 18 + Vite + MUI + @zxing/library (сканер). PWA с офлайн-режимом.
- **Авторизация:** Keycloak 26 (OIDC, PKCE S256), realm `lab`, публичный клиент `lab-pwa`.
- **Инфраструктура:** Docker Compose. БД — PostgreSQL 15.

## 3. Структура репозитория

```
backend/
  app/
    api/v1/          # эндпоинты: auth, users, nomenclature, packages, grants,
                     # purchase_orders, search, transactions, reports, router
    core/            # auth.py (Keycloak JWT, resolve_user), security, net, telegram
    models/entities.py  # ORM-модели
    schemas.py       # Pydantic-схемы
    services/        # codes.py (GS1/MOD-10, DataMatrix), inventory.py (low stock)
    config.py        # Settings (pydantic-settings)
    database.py      # engine, SessionLocal, get_db
    main.py          # create_app (factory)
    seed_catalog.py  # боевой каталог (53 позиции, идемпотентно по external_id)
  seed_demo.py       # демо-данные (для контура demo)
  alembic/versions/  # миграции 0001..0008
  tests/             # pytest + pytest-asyncio, helpers.py
pwa/
  src/
    api/client.ts, types.ts     # axios-инстанс `api`, типы
    pages/           # Login, Home, Search, ScanPage, Register, WriteOff, OpenPackage,
                     # Relocate, PackageDetails, PurchaseOrders, MyPackages, Admin, ...
    components/      # Scanner, PackageCard, Layout, ProtectedRoute, OutboxManager, ...
    store/           # auth.ts (Keycloak), outbox.ts, writeOffSession.ts
    utils/           # keycloak.ts, gs1.ts, fefo.ts, idbCache.ts, csv.ts
telegram-bot/        # (в работе) уведомления и связка аккаунтов
code-generator/      # генерация/печать этикеток DataMatrix (принтер Brother)
db/init.sql          # создаёт роли при первом старте
infra/certs/         # TLS-сертификаты (или ./certs-live для домена)
docker-compose.yml   # сервисы + профиль `demo`
```

## 4. Команды

```bash
# Поднять всё (боевой контур)
docker compose up -d --build

# Демо-контур (отдельная БД, баннер DEMO DATA, порт 8443)
docker compose --profile demo up -d --build

# Тесты (реальные миграции, БД lab_test; Keycloak подменяется)
docker compose exec backend python -m pytest tests/ -v --tb=short

# Миграции вручную (ОТ ВЛАДЕЛЬЦА lab, не от lab_app!)
docker compose exec backend bash -c "DATABASE_URL=postgresql+asyncpg://lab:lab@db:5432/lab alembic upgrade head"

# Наполнение/сброс демо
docker compose --profile demo run --rm migrate-demo sh -c "alembic upgrade head && python seed_demo.py --reset"

# Логи
docker compose logs backend --tail=30 --no-color
```

## 5. Ключевые архитектурные решения

1. **Авторизация — только Keycloak.** Эндпоинт `/auth/me` отдаёт профиль. Роль назначается при ПЕРВОМ входе: email в `INITIAL_ADMIN_EMAILS` → `admin`, иначе `user`. Google/dev-вход удалены.
2. **Две роли БД.** `lab` — владелец (миграции, seed). `lab_app` — прикладная роль с минимальными правами; под ней работает `backend`. Поэтому `backend` НЕ может выполнять DDL — миграции гоняет сервис `migrate` (под `lab`).
3. **Append-only журнал.** Транзакции не редактируются. Коррекция = новая строка `type="correction"` + запись в `audit_log` с причиной.
4. **Идемпотентность** списания по `Idempotency-Key` (UUID, таблица хранит ответ).
5. **Отзыв сессий** через `users.sessions_invalid_before` + claim `auth_time` (не через `token_version`).
6. **Два контура** (боевой/демо) с общим Keycloak. У демо свой `PUBLIC_ORIGIN_DEMO`, свой БД-том, принтер в `PRINTER_DRY_RUN=true`.
7. **Офлайн:** IndexedDB-кэш (`idbCache.ts`) + outbox отложенной отправки (`outbox.ts`).
8. **FEFO** при подсказке упаковок (`utils/fefo.ts`).

## 6. Модель данных (ключевое)

- `users`: google_email, role, is_active, default_grant_id, token_version, **sessions_invalid_before**, deactivated_at, pii_removed_at.
- `nomenclature`: name, synonyms[], cas_number, unit, category, tracking_mode (`free|per_unit|by_measure`), min_stock, **manufacturer, description, pack_size, external_id**, nomenclature_code (14 цифр, `200…` + контрольная MOD-10).
- `packages`: nomenclature_id, batch_number, nominal_amount, current_amount, expiry_date, zone (`storage|in_use`), **location** (адрес), placement_status (`pending|placed`), grant_id, datamatrix_code, opened_at/by, reserved_by/until.
- `transactions`: package_id, user_id, grant_id, type (`receive|move|open|write_off|correction|reserve|unreserve`), amount, from/to_location, idempotency_key.
- `grants`, `purchase_orders`, `audit_log`, `account_link_codes`, `link_attempts`.

## 7. Адресация хранения

Формат: `ПОМЕЩЕНИЕ-МЕБЕЛЬ-ЯРУС[-СЕКЦИЯ]`, пример `L002-C01-03-A`. Без пробелов, латиница/цифры/дефис, заглавные префиксы.

| Часть | Значение | Примеры |
|---|---|---|
| ПОМЕЩЕНИЕ | тип+номер | `S041` склад, `C001` клеточная, `L002` лаборатория, `W103` офис |
| МЕБЕЛЬ | тип+номер | `C` шкаф, `R` стеллаж, `T` стол, `D` ящик, `F` вытяжной шкаф, `RF` холодильник, `FZ` морозильник |
| ЯРУС | `01`,`02`… | стеллажи/шкафы/столы — снизу вверх (`01`=нижняя); холодильники/морозильники — сверху вниз (`01`=верхняя) |
| СЕКЦИЯ | опц. | `A`/`B`/`C` части полки; `B01`… бокс; ярус `00` = пол/под мебелью |

- Зоны: `storage` (запечатанное, склад) и `in_use` (вскрытое, рабочая зона). Переход = вскрытие.
- QR локации: `LOC:<адрес>`. Упаковка: GS1 DataMatrix `(01)<код>(10)<партия>(15)<срок>(21)<ид>`.
- **Уровень адреса по числу сегментов:** 2 сегмента (`L002-RF01`) = контейнер целиком (холодильник/стеллаж) → содержимое группируется по полкам; 3+ сегментов = конкретная полка/секция → плоский список.

## 8. Текущий статус и план

| Шаг | Содержание | Статус |
|---|---|---|
| 1.5 | Авторизация Keycloak, отзыв сессий | ✅ |
| 1.6 | Каталог (53 позиции), фасовка, автозаполнение категорий/производителей, англ. интерфейс | ✅ |
| 1.7 | Камера-модалка, уведомления по центру, остановка камеры по `paused` | ✅ |
| 6 | Диалог после скана локации + страница содержимого адреса | 🔧 в работе |
| 6C | Схема места | ⬜ |
| 5б | Инвентаризация | ⬜ |
| 7 | OCR-автозаполнение | ⬜ |
| 8 | Импорт/экспорт номенклатур между лабораториями | ⬜ |

## 9. Известные нюансы (грабли)

- **Сервис-воркер:** в `vite.config.ts` обязателен `navigateFallbackDenylist: [/^\/auth\//, /^\/api\//, /^\/ca\.crt$/]`, иначе SPA перехватывает маршруты Keycloak/API.
- **Scanner:** камера перезапускается по изменению `paused` (зависимость `[paused]`). НЕ возвращать зависимость `[]` — камера зависнет и будет висеть в фоне.
- **Демо-принтер** только `PRINTER_DRY_RUN=true`, чтобы демо не печатало реальные этикетки.
- **Keycloak issuer один** на оба контура (`${PUBLIC_ORIGIN}/auth`); демо использует абсолютный `VITE_KEYCLOAK_URL`.
- **`token_version` больше не используется** для отзыва; только `sessions_invalid_before` + `auth_time`.
- Тесты подменяют `get_current_user` (заголовок `X-Test-Email`), Keycloak в тестах не поднимается.

## 10. Безопасность

- Минимальные права `lab_app`; DDL только через `migrate` (роль `lab`).
- Анонимизация PII при деактивации (обнуление email/telegram, `pii_removed_at`).
- Секреты — только в `.env` (`JWT_SECRET`, `INTERNAL_API_SECRET`, пароли). Не коммитить.
- Отзыв всех сессий: `POST /users/me/logout-all`.

## 11. Конвенции

- Язык интерфейса — **английский** (данные в БД могут быть на русском).
- Миграции: `0001_…`, `0008_…` (последовательные номера, `down_revision` по цепочке).
- Коммиты: `Step X.Y: <что сделано>`.
- Новые поля в `entities.py` + `schemas.py` (Create/Update/Out) + миграция.
- Тесты рядом в `backend/tests/`, используют `helpers.login/create_nomenclature/create_package`.
```

---

## 2. Бэкенд: фильтр `location_prefix` в `packages.py`

В `list_packages` уже есть точный фильтр `location`. Добавляю префиксный (с учётом границы сегмента, чтобы `L002-C01` не матчил `L002-C011`).

**Правка 1 — параметр.** В сигнатуре `list_packages`, **сразу после** строки `location: str | None = None,` добавьте:

```python
    location_prefix: str | None = None,
```

**Правка 2 — условие.** **Сразу после** блока `if location: stmt = stmt.where(Package.location == location)` добавьте:

```python
    if location_prefix:
        stmt = stmt.where(
            or_(
                Package.location == location_prefix,
                Package.location.startswith(location_prefix + "-"),
            )
        )
```

**Правка 3 — импорт.** Убедитесь, что в импортах из `sqlalchemy` есть `or_` (рядом с `select`, `func`). Если нет — добавьте.

Это даст `GET /packages?location_prefix=L002-RF01` (все полки холодильника) и `...=L002-C01-03` (полка со всеми секциями A/B/C).

