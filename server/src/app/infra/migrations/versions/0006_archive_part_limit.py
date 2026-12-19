# Allow eight archive release parts.
# Revision ID: 0006
# Revises: 0005

from collections.abc import Sequence

from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "archive_release_parts"
CONSTRAINT = "ck_archive_release_parts_part_index_range"


def limit_parts(limit: int) -> None:
    """Replace the CHECK constraint on the part index."""
    op.drop_constraint(op.f(CONSTRAINT), TABLE, type_="check")
    op.create_check_constraint(op.f(CONSTRAINT), TABLE, f"part_index BETWEEN 1 AND {limit}")


def upgrade() -> None:
    """Raise the part limit to eight."""
    limit_parts(8)


def downgrade() -> None:
    """Restore the limit of four, dropping the parts beyond it."""
    op.execute(f"DELETE FROM {TABLE} WHERE part_index > 4")  # noqa: S608 - constant of this revision
    limit_parts(4)
