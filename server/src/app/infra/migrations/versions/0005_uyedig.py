# Rename deadwax to uyedig in stored data.
# Revision ID: 0005
# Revises: 0004

from collections.abc import Sequence

from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CONSTRAINT = "ck_covers_cover_origin"


def rename(old: str, new: str) -> None:
    """Rename the version columns and the cover origin, with its CHECK constraint."""
    for table in ("dossiers", "archive_release_parts"):
        op.alter_column(table, f"{old}_version", new_column_name=f"{new}_version")
    op.drop_constraint(op.f(CONSTRAINT), "covers", type_="check")
    for column in ("origin", "source"):
        op.execute(f"UPDATE covers SET {column} = '{new}' WHERE {column} = '{old}'")  # noqa: S608 - constants of this revision
    op.create_check_constraint(op.f(CONSTRAINT), "covers", f"origin IN ('upload', '{new}')")


def upgrade() -> None:
    """Rename deadwax to uyedig."""
    rename("deadwax", "uyedig")


def downgrade() -> None:
    """Rename uyedig back to deadwax."""
    rename("uyedig", "deadwax")
