# Archive release parts.
# Revision ID: 0004
# Revises: 0003

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add catalog parts and their dossier and cover references."""
    op.create_table(
        "archive_release_parts",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("review_id", sa.String(36), nullable=False),
        sa.Column("part_index", sa.Integer(), nullable=False),
        sa.Column("artist", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("year", sa.Integer(), nullable=True),
        sa.Column("label", sa.Text(), nullable=True),
        sa.Column("dossier", postgresql.JSONB(none_as_null=True), nullable=True),
        sa.Column("deadwax_version", sa.String(64), nullable=False),
        sa.Column("cover_id", sa.String(36), nullable=True),
        sa.CheckConstraint(
            "part_index BETWEEN 1 AND 4", name=op.f("ck_archive_release_parts_part_index_range")
        ),
        sa.ForeignKeyConstraint(
            ["review_id"],
            ["archive_cards.review_id"],
            name=op.f("fk_archive_release_parts_review_id_archive_cards"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["cover_id"],
            ["covers.id"],
            name=op.f("fk_archive_release_parts_cover_id_covers"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_archive_release_parts")),
        sa.UniqueConstraint(
            "review_id", "part_index", name=op.f("uq_archive_release_parts_review_id")
        ),
    )


def downgrade() -> None:
    """Drop the archive release parts table."""
    op.drop_table("archive_release_parts")
