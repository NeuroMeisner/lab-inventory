"""add idempotency support to transactions

Revision ID: 0005
Revises: 0004
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Добавляем поля для идемпотентности в существующую таблицу
    op.add_column("transactions", sa.Column("idempotency_key", UUID(as_uuid=True), nullable=True))
    op.add_column("transactions", sa.Column("response_json", JSONB, nullable=True))
    
    # Уникальный индекс для предотвращения дублей
    op.create_index(
        "idx_transactions_idempotency_key",
        "transactions",
        ["idempotency_key"],
        unique=True,
        postgresql_where=sa.text("idempotency_key IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("idx_transactions_idempotency_key", table_name="transactions")
    op.drop_column("transactions", "response_json")
    op.drop_column("transactions", "idempotency_key")