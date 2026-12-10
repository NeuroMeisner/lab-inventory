"""append-only journal: lab_app role without UPDATE/DELETE on transactions/audit_log

Revision ID: 0006
Revises: 0005
"""
import os

from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    password = os.environ.get("APP_DB_PASSWORD", "lab-app-pilot")
    # DO-блоки не принимают bind-параметры, поэтому пароль — литерал с экранированием.
    pw_literal = password.replace("'", "''")

    conn = op.get_bind()
    role_exists = conn.execute(sa.text("SELECT 1 FROM pg_roles WHERE rolname = 'lab_app'")).scalar()
    if role_exists:
        op.execute(f"ALTER ROLE lab_app PASSWORD '{pw_literal}'")
    else:
        op.execute(f"CREATE ROLE lab_app LOGIN PASSWORD '{pw_literal}'")

    op.execute("DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO lab_app', current_database()); END $$;")
    op.execute("GRANT USAGE ON SCHEMA public TO lab_app")
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO lab_app")
    op.execute("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO lab_app")

    # Журнал — только чтение и добавление.
    op.execute("REVOKE UPDATE, DELETE, TRUNCATE ON TABLE transactions, audit_log FROM lab_app")

    # Будущие таблицы/последовательности владельца тоже доступны приложению.
    op.execute("ALTER DEFAULT PRIVILEGES FOR ROLE lab IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lab_app")
    op.execute("ALTER DEFAULT PRIVILEGES FOR ROLE lab IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO lab_app")


def downgrade() -> None:
    conn = op.get_bind()
    role_exists = conn.execute(sa.text("SELECT 1 FROM pg_roles WHERE rolname = 'lab_app'")).scalar()
    if not role_exists:
        return

    op.execute("ALTER DEFAULT PRIVILEGES FOR ROLE lab IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM lab_app")
    op.execute("ALTER DEFAULT PRIVILEGES FOR ROLE lab IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM lab_app")
    op.execute("REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM lab_app")
    op.execute("REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM lab_app")
    op.execute("REVOKE USAGE ON SCHEMA public FROM lab_app")
    op.execute("DO $$ BEGIN EXECUTE format('REVOKE CONNECT ON DATABASE %I FROM lab_app', current_database()); END $$;")

    # Роль НЕ удаляем: она кластерная и используется в других БД (например, lab).
    # DROP ROLE здесь упал бы с "cannot be dropped because some objects depend on it",
    # что ломает тестовый цикл downgrade -> upgrade.
    # Полное удаление — вручную и в каждой БД: DROP OWNED BY lab_app; затем DROP ROLE lab_app;