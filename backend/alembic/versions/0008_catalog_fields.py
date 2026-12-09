"""catalog fields: manufacturer, description, pack_size, external_id

Revision ID: 0008
Revises: 0007
"""
from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("nomenclature", sa.Column("manufacturer", sa.String(100), nullable=True))
    op.add_column("nomenclature", sa.Column("description", sa.Text(), nullable=True))
    op.add_column("nomenclature", sa.Column("pack_size", sa.Numeric(10, 3), nullable=True))
    op.add_column("nomenclature", sa.Column("external_id", sa.String(50), nullable=True))
    op.create_unique_constraint("uq_nomenclature_external_id", "nomenclature", ["external_id"])


def downgrade() -> None:
    op.drop_constraint("uq_nomenclature_external_id", "nomenclature", type_="unique")
    op.drop_column("nomenclature", "external_id")
    op.drop_column("nomenclature", "pack_size")
    op.drop_column("nomenclature", "description")
    op.drop_column("nomenclature", "manufacturer")