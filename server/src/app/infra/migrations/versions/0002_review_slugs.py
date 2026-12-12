# Readable review slugs, backfilled from artist and title.
# Revision ID: 0002
# Revises: 0001
# Create Date: 2026-12-12 12:00:00.000000

import re
import unicodedata
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# A frozen copy of `app.services.slugs` as of this revision; revisions import nothing from `app`.
CYRILLIC = "абвгдеёжзийклмнопрстуфхцчшщъыьэюяєіїґў"
LATIN = "a b v g d e e zh z i y k l m n o p r s t u f kh ts ch sh shch - y - e yu ya ye i yi g u"
LETTERS = {
    letter: latin.strip("-") for letter, latin in zip(CYRILLIC, LATIN.split(" "), strict=True)
}
LETTERS |= {"ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "đ": "d", "ð": "d", "ł": "l", "þ": "th"}
LETTERS |= {"\u0131": "i", "&": " and "}


def slugify(text: str) -> str:
    """Transliterate text to lowercase ASCII words joined by hyphens."""
    lowered = "".join(LETTERS.get(char, char) for char in text.casefold())
    ascii_text = unicodedata.normalize("NFKD", lowered).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "-", ascii_text).strip("-")[:80].rstrip("-")


def upgrade() -> None:
    """Apply this revision."""
    op.add_column("reviews", sa.Column("slug", sa.String(length=100), nullable=True))
    if op.get_context().as_sql:
        # Offline SQL cannot read rows; IDs are unique placeholders until the next save.
        op.execute("UPDATE reviews SET slug = id")
    else:
        backfill(op.get_bind())
    op.alter_column("reviews", "slug", nullable=False)
    op.create_unique_constraint(op.f("uq_reviews_slug"), "reviews", ["slug"])


def backfill(connection: sa.Connection) -> None:
    """Give every review a unique slug, oldest first."""
    rows = connection.execute(
        sa.text(
            "SELECT id, tech->>'artist', tech->>'title', artist_query, album_query"
            " FROM reviews ORDER BY created_at, id"
        )
    ).all()
    taken: set[str] = set()
    for review_id, artist, title, artist_query, album_query in rows:
        base = slugify(f"{artist or artist_query} {title or album_query}") or "review"
        slug, number = base, 2
        while slug in taken:
            slug, number = f"{base}-{number}", number + 1
        taken.add(slug)
        connection.execute(
            sa.text("UPDATE reviews SET slug = :slug WHERE id = :id"),
            {"slug": slug, "id": review_id},
        )


def downgrade() -> None:
    """Revert this revision."""
    op.drop_constraint(op.f("uq_reviews_slug"), "reviews", type_="unique")
    op.drop_column("reviews", "slug")
