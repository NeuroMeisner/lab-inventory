"""library full-text search and view log

Revision ID: 0012
Revises: 0011
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import TSVECTOR

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "document_views",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("document_id", sa.Integer(),
                  sa.ForeignKey("documents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("kind", sa.String(10), nullable=False, server_default="view"),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("viewed_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_document_views_document", "document_views", ["document_id"])
    op.create_index("ix_document_views_viewed_at", "document_views", ["viewed_at"])

    op.add_column(
        "documents",
        sa.Column(
            "content_tsv", TSVECTOR(),
            sa.Computed("to_tsvector('simple', coalesce(content_text, ''))", persisted=True),
            nullable=True,
        ),
    )
    op.create_index("ix_documents_content_tsv", "documents", ["content_tsv"], postgresql_using="gin")


def downgrade() -> None:
    op.drop_index("ix_documents_content_tsv", table_name="documents")
    op.drop_column("documents", "content_tsv")
    op.drop_index("ix_document_views_viewed_at", table_name="document_views")
    op.drop_index("ix_document_views_document", table_name="document_views")
    op.drop_table("document_views")