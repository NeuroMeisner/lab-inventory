"""locations directory

Revision ID: 0009
Revises: 0008
"""
from alembic import op
import sqlalchemy as sa

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "locations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("code", sa.String(50), nullable=False),
        sa.Column("shelf_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("has_sections", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_unique_constraint("uq_locations_code", "locations", ["code"])


def downgrade() -> None:
    op.drop_constraint("uq_locations_code", "locations", type_="unique")
    op.drop_table("locations")