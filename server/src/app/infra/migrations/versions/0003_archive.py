# Archive cards, VK source posts, and the archive review status.
# Revision ID: 0003
# Revises: 0002
# Create Date: 2026-12-13 00:00:00.000000

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

STATUSES = ("draft", "scheduled", "published", "missed", "archive")
OLD_STATUSES = ("draft", "scheduled", "published", "missed")


def status_check(values: tuple[str, ...]) -> str:
    """SQL of the review status CHECK constraint."""
    listed = ", ".join(f"'{value}'" for value in values)
    return f"status IN ({listed})"


def upgrade() -> None:
    """Add the archive status and its Postgres-only tables."""
    op.drop_constraint(op.f("ck_reviews_review_status"), "reviews", type_="check")
    op.create_check_constraint(op.f("ck_reviews_review_status"), "reviews", status_check(STATUSES))

    op.create_table(
        "vk_posts",
        sa.Column("vk_id", sa.String(length=32), nullable=False),
        sa.Column("post_url", sa.Text(), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("signature", sa.String(length=300), nullable=True),
        sa.Column("body", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("vk_id", name=op.f("pk_vk_posts")),
    )
    op.create_index(op.f("ix_vk_posts_published_at"), "vk_posts", ["published_at"], unique=False)

    op.create_table(
        "archive_cards",
        sa.Column("review_id", sa.String(length=36), nullable=False),
        sa.Column("release_key", sa.String(length=160), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "date_source",
            sa.Enum(
                "post",
                "playlist",
                "none",
                name="archive_date_source",
                native_enum=False,
                create_constraint=True,
                length=16,
            ),
            nullable=False,
        ),
        sa.Column("date_reason", sa.Text(), nullable=True),
        sa.Column(
            "source_playlists",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("primary_post_id", sa.String(length=32), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["review_id"],
            ["reviews.id"],
            name=op.f("fk_archive_cards_review_id_reviews"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("review_id", name=op.f("pk_archive_cards")),
        sa.UniqueConstraint("release_key", name=op.f("uq_archive_cards_release_key")),
    )
    op.create_index(
        op.f("ix_archive_cards_published_at"),
        "archive_cards",
        ["published_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_archive_cards_updated_at"),
        "archive_cards",
        ["updated_at"],
        unique=False,
    )

    op.create_table(
        "archive_card_posts",
        sa.Column("review_id", sa.String(length=36), nullable=False),
        sa.Column("vk_id", sa.String(length=32), nullable=False),
        sa.ForeignKeyConstraint(
            ["review_id"],
            ["archive_cards.review_id"],
            name=op.f("fk_archive_card_posts_review_id_archive_cards"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["vk_id"],
            ["vk_posts.vk_id"],
            name=op.f("fk_archive_card_posts_vk_id_vk_posts"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("review_id", "vk_id", name=op.f("pk_archive_card_posts")),
    )


def downgrade() -> None:
    """Remove the archive tables and restore the four-value status."""
    op.drop_table("archive_card_posts")
    op.drop_index(op.f("ix_archive_cards_updated_at"), table_name="archive_cards")
    op.drop_index(op.f("ix_archive_cards_published_at"), table_name="archive_cards")
    op.drop_table("archive_cards")
    op.drop_index(op.f("ix_vk_posts_published_at"), table_name="vk_posts")
    op.drop_table("vk_posts")
    op.drop_constraint(op.f("ck_reviews_review_status"), "reviews", type_="check")
    op.create_check_constraint(
        op.f("ck_reviews_review_status"), "reviews", status_check(OLD_STATUSES)
    )
