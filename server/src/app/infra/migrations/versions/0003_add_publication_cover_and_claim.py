# Record the cover and the scheduler claim time of each publication.
# Revision ID: 0003
# Revises: 0002
# Create Date: 2026-12-08 06:46:34.443116

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    # SQLite adds a column in place, so offline (--sql) mode needs no batch reflection.
    op.add_column("publications", sa.Column("cover_id", sa.String(length=36), nullable=True))
    op.add_column("publications", sa.Column("claimed_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    """Revert this revision."""
    with op.batch_alter_table("publications", schema=None) as batch_op:
        batch_op.drop_column("claimed_at")
        batch_op.drop_column("cover_id")
