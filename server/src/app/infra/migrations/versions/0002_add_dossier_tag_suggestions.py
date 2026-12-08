# Add the ranked tag suggestions of each dossier.
# Revision ID: 0002
# Revises: 0001
# Create Date: 2026-12-08 03:40:08.686851

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    # SQLite adds a column in place, so offline (--sql) mode needs no batch reflection.
    op.add_column(
        "dossiers",
        sa.Column("tag_suggestions", sa.JSON(), server_default=sa.text("'[]'"), nullable=False),
    )


def downgrade() -> None:
    """Revert this revision."""
    with op.batch_alter_table("dossiers", schema=None) as batch_op:
        batch_op.drop_column("tag_suggestions")
