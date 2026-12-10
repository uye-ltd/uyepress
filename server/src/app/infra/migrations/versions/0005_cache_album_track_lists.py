# Cache the complete track lists of album pages.
# Revision ID: 0005
# Revises: 0004
# Create Date: 2026-12-11 02:10:52.611417

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    op.create_table(
        "album_cache",
        sa.Column("url", sa.String(length=2048), nullable=False),
        sa.Column("tracks", sa.JSON(), nullable=False),
        sa.Column("fetched_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("url", name=op.f("pk_album_cache")),
    )


def downgrade() -> None:
    """Revert this revision."""
    op.drop_table("album_cache")
