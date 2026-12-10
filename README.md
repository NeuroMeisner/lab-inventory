# Lab Inventory System

Система учёта расходных материалов лаборатории без кладовщика.
Ядро: **FastAPI + PostgreSQL 15**, интерфейс — **PWA (React + Vite + MUI)**,
аутентификация — **Keycloak 26 (OIDC)**.

## Архитектура

| Сервис | Назначение |
|---|---|
| `backend` | FastAPI + SQLAlchemy 2.0 (async) + Alembic. Роли БД: `lab` (владелец, миграции) и `lab_app` (минимальные права приложения). Журнал транзакций append-only. |
| `pwa` | React PWA: поиск, сканирование (QR локаций / DataMatrix упаковок), списание, вскрытие, перемещение, резерв, приёмка, админка. Офлайн: IndexedDB-кэш + outbox отложенной отправки. |
| `keycloak` + `keycloak-db` | IdP (OIDC), realm `lab`, публичный клиент `lab-pwa` (PKCE S256). |
| `migrate` | Накатывает миграции и заполняет боевую БД каталогом (`seed_catalog.py`). |
| `code-generator` | Генерация и печать этикеток DataMatrix (принтер Brother). |
| `telegram-bot` | Уведомления и связка аккаунтов (в работе). |
| `db-backup` | Ежедневный бэкап БД (хранение 14 дней). |

## Два контура: боевой и демо

Контуры изолированы (разные БД), но используют один Keycloak:
- **Боевой** — БД `lab`, реальный каталог расходников (`seed_catalog.py`, импорт из таблицы лаборатории).
- **Демо** — профиль compose `demo`, БД `lab_demo`, показательные данные (`seed_demo.py`), баннер **DEMO DATA**, печать этикеток в режиме dry-run. Демо-БД можно сбрасывать без последствий.

## Быстрый старт

### 1. Переменные окружения
cp .env.example .env
Заполните в `.env`:

| Переменная | Что указать |
|---|---|
| `PUBLIC_ORIGIN` | Внешний HTTPS-адрес боевого контура, напр. `https://10.55.124.157` |
| `PUBLIC_ORIGIN_DEMO` | Адрес демо-контура, напр. `https://10.55.124.157:8443` |
| `INITIAL_ADMIN_EMAILS` | E-mail админов через запятую |
| `KEYCLOAK_ADMIN_USER` / `KEYCLOAK_ADMIN_PASSWORD` | Вход в консоль Keycloak |
| `APP_DB_PASSWORD` | Пароль прикладной роли `lab_app` |
| `CERTS_DIR` | Папка с TLS-сертификатами (по умолчанию `./infra/certs`) |
| `JWT_SECRET`, `INTERNAL_API_SECRET` | Секреты (сменить в проде) |

### 2. Запуск контейнеров
docker compose up -d --build
Поднимаются: `db`, `migrate`, `backend`, `pwa`, `keycloak`, `keycloak-db`, `code-generator`, `db-backup`.

Проверка:
docker compose ps
docker compose logs backend --tail=20
curl -k https://<PUBLIC_ORIGIN>/api/v1/health

### 3. Настройка Keycloak (однократно)
Консоль: `https://<PUBLIC_ORIGIN>/auth/admin/` (логин/пароль — `KEYCLOAK_ADMIN_*`).

1. Создать realm **`lab`**.
2. Создать клиент **`lab-pwa`**:
   - Client type: `OpenID Connect`, **Client authentication: OFF** (публичный).
   - Authentication flow: `Standard flow`.
   - Valid redirect URIs: `<PUBLIC_ORIGIN>/*` и `<PUBLIC_ORIGIN_DEMO>/*`.
   - Web origins: `<PUBLIC_ORIGIN>` и `<PUBLIC_ORIGIN_DEMO>`.
   - Advanced → PKCE Code Challenge Method: `S256`.
3. Убедиться, что в client scopes есть маппер **email** (claim `email` в токене).
4. Создать пользователей (Users → Add user), `Email verified = ON`, задать пароли.

Роль назначается бэкендом при **первом** входе: e-mail есть в `INITIAL_ADMIN_EMAILS` → `admin`, иначе `user`.

### 4. Демо-контур (опционально)
docker compose --profile demo up -d --build

Демо открывается по `<PUBLIC_ORIGIN_DEMO>` с баннером DEMO DATA. Сброс демо-данных:
docker compose --profile demo run --rm migrate-demo sh -c "alembic upgrade head && python seed_demo.py --reset"

## Тесты

docker compose exec backend python -m pytest tests/ -v --tb=short

Тесты используют реальные Alembic-миграции и отдельную БД `lab_test`. Аутентификация в тестах подменяется тестовой зависимостью (без Keycloak).

## Адресация хранения

Формат адреса: `ПОМЕЩЕНИЕ-МЕБЕЛЬ-ЯРУС[-СЕКЦИЯ]`, пример `L002-C01-03-A`.

| Часть | Значение | Примеры |
|---|---|---|
| ПОМЕЩЕНИЕ | тип + номер | `S041` склад, `C001` клеточная, `L002` лаборатория, `W103` офис |
| МЕБЕЛЬ | тип + номер | `C01` шкаф, `R01` стеллаж, `T01` стол, `D01` ящик, `F01` вытяжной шкаф, `RF01` холодильник, `FZ01` морозильник |
| ЯРУС | `01`, `02`… | для стеллажей/шкафов/столов снизу вверх (`01`=нижняя); для холодильников/морозильников сверху вниз (`01`=верхняя) |
| СЕКЦИЯ | опционально | `A`/`B`/`C` (лево/центр/право), `B01`… (бокс на полке) |

Зоны: `storage` (склад, запечатанное, префикс `S-`) и `in_use` (вскрытое, рабочая зона). Переход между зонами = вскрытие упаковки.

- QR локации: `LOC:<адрес>` (клеится на мебель/дверцы холодильников).
- Код упаковки: GS1 DataMatrix `(01)<код номенклатуры>(10)<партия>(15)<срок>(21)<ид упаковки>`.

## Основные эндпоинты

- `/auth/me` — профиль текущего пользователя (по токену Keycloak).
- `/nomenclature` — CRUD (создание/изменение — админ), `/nomenclature/categories`, `/nomenclature/manufacturers`.
- `/packages` — список/создание, `/location` (перемещение), `/open` (вскрытие), `/reserve` + `DELETE /reserve`, `/write-off`, коррекция.
- `/transactions` — история движений с фильтрами.
- `/users/me`, `/users/me/logout-all` (отзыв сессий), `/users/{id}/deactivate`, связка аккаунтов.
- `/grants`, `/purchase-orders` (+ `/receive`, `/cancel`).
- `/search?q=` — нечёткий поиск (название/синонимы/CAS).
- `/reports` — расход по грантам.

## Переменные окружения

| Переменная | Назначение | По умолчанию |
|---|---|---|
| `PUBLIC_ORIGIN` | HTTPS-адрес боевого контура | — |
| `PUBLIC_ORIGIN_DEMO` | HTTPS-адрес демо-контура | — |
| `INITIAL_ADMIN_EMAILS` | e-mail админов через запятую | `admin@lab.test` |
| `KEYCLOAK_REALM` / `KEYCLOAK_CLIENT_ID` | realm / OIDC-клиент | `lab` / `lab-pwa` |
| `KEYCLOAK_ADMIN_USER` / `KEYCLOAK_ADMIN_PASSWORD` | админ консоли Keycloak | `admin` / `admin-change-me` |
| `KEYCLOAK_DB_PASSWORD` | БД Keycloak | `keycloak-secret` |
| `APP_DB_PASSWORD` | пароль роли `lab_app` | `lab-app-pilot` |
| `JWT_SECRET` | legacy (аутентификация через Keycloak) | — |
| `CERTS_DIR` | папка TLS-сертификатов | `./infra/certs` |
| `SERVER_LAN_IP` | IP для самоподписанного сертификата | `127.0.0.1` |
| `SCHEDULER_ENABLED` | планировщик (просрочка, низкий остаток) | `true` |
| `BOT_TOKEN` / `INTERNAL_API_SECRET` / `TELEGRAM_BOT_WEBHOOK_URL` | Telegram-бот | пусто |
| `PRINTER_MODEL` / `PRINTER_ADDRESS` / `LABEL_SIZE` / `PRINTER_DRY_RUN` | принтер этикеток | `QL-800` / пусто / `62x100` / `false` |

## Стек

FastAPI · SQLAlchemy 2.0 (async, asyncpg) · Alembic · PyJWT · Keycloak 26 ·
React 18 · Vite · MUI · @zxing/library · APScheduler · pytest + pytest-asyncio · Docker Compose