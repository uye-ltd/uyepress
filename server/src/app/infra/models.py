import uuid
from datetime import UTC, datetime
from typing import Final, override

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Dialect,
    Enum,
    ForeignKey,
    Integer,
    MetaData,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

NAMING_CONVENTION: Final[dict[str, str]] = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}
REVIEW_STATUSES: Final[tuple[str, ...]] = ("draft", "scheduled", "published", "missed", "archive")
POST_MODES: Final[tuple[str, ...]] = ("caption", "text")
LOOKUP_STATUSES: Final[tuple[str, ...]] = ("pending", "running", "done", "failed")
COVER_ORIGINS: Final[tuple[str, ...]] = ("upload", "deadwax")
PUBLICATION_KINDS: Final[tuple[str, ...]] = ("channel", "test")
ARCHIVE_DATE_SOURCES: Final[tuple[str, ...]] = ("post", "playlist", "none")


def new_id() -> str:
    """Generate a random UUID string primary key."""
    return str(uuid.uuid4())


def utc_now() -> datetime:
    """Return the current time in UTC."""
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator[datetime]):
    """Store aware datetimes as `timestamptz`, reject naive ones, and load them back in UTC."""

    impl = DateTime(timezone=True)
    cache_ok = True

    @override
    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("Timestamps must be timezone-aware")
        return value.astimezone(UTC)

    @override
    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is None:
            return None

        # SQLite stores naive UTC; only `app.tools.migrate_sqlite` reads it.
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def status_enum(name: str, values: tuple[str, ...]) -> Enum:
    """Build a string column type restricted to a closed set by a CHECK constraint."""
    return Enum(*values, name=name, native_enum=False, create_constraint=True, length=16)


class Base(DeclarativeBase):
    """Declarative base whose metadata Alembic migrates."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class Review(Base):
    """A review being written or already published."""

    __tablename__ = "reviews"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)

    # Readable URL name, unique; see `app.services.slugs`.
    slug: Mapped[str] = mapped_column(String(100), unique=True)

    artist_query: Mapped[str] = mapped_column(String(300))
    album_query: Mapped[str] = mapped_column(String(300))
    status: Mapped[str] = mapped_column(
        status_enum("review_status", REVIEW_STATUSES),
        default="draft",
        index=True,
    )
    post_mode: Mapped[str] = mapped_column(status_enum("post_mode", POST_MODES), default="caption")

    # ProseMirror document of the author's text.
    body: Mapped[dict[str, object] | None] = mapped_column(JSONB)

    # Tech part as edited by the author, and the values last derived from the dossier.
    tech: Mapped[dict[str, object]] = mapped_column(JSONB, default=dict)
    tech_auto: Mapped[dict[str, object]] = mapped_column(JSONB, default=dict)

    cover_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("covers.id", ondelete="SET NULL", use_alter=True),
    )
    year_query: Mapped[int | None] = mapped_column()
    label_query: Mapped[str | None] = mapped_column(String(300))
    lookup_status: Mapped[str] = mapped_column(
        status_enum("lookup_status", LOOKUP_STATUSES),
        default="pending",
    )
    lookup_error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime,
        default=utc_now,
        index=True,
    )

    dossier: Mapped[Dossier | None] = relationship(
        back_populates="review",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    covers: Mapped[list[Cover]] = relationship(
        back_populates="review",
        cascade="all, delete-orphan",
        passive_deletes=True,
        foreign_keys="Cover.review_id",
        order_by="Cover.position",
    )
    cover: Mapped[Cover | None] = relationship(foreign_keys=[cover_id], post_update=True)
    publications: Mapped[list[Publication]] = relationship(
        back_populates="review",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    archive: Mapped[ArchiveCard | None] = relationship(
        back_populates="review",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class ArchiveCard(Base):
    """Archive metadata of a review imported from the UYEBAR VK community."""

    __tablename__ = "archive_cards"

    review_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("reviews.id", ondelete="CASCADE"),
        primary_key=True,
    )

    # Stable key of the release in the migration ledger.
    release_key: Mapped[str] = mapped_column(String(160), unique=True)

    # Historical date: the latest linked post, else the latest playlist edit time.
    published_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    date_source: Mapped[str] = mapped_column(
        status_enum("archive_date_source", ARCHIVE_DATE_SOURCES),
        default="none",
    )
    date_reason: Mapped[str | None] = mapped_column(Text)

    # VK playlists that contained the release: id, url, title, updated_at.
    source_playlists: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB,
        default=list,
        server_default=text("'[]'::jsonb"),
    )

    # VK id of the post whose link the public card opens.
    primary_post_id: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now, index=True)

    review: Mapped[Review] = relationship(back_populates="archive")
    posts: Mapped[list[VkPost]] = relationship(
        secondary="archive_card_posts",
        back_populates="cards",
        order_by="VkPost.published_at, VkPost.vk_id",
    )
    parts: Mapped[list[ArchiveReleasePart]] = relationship(
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="ArchiveReleasePart.part_index",
    )


class ArchiveReleasePart(Base):
    """One catalog release on a multi-release archive card."""

    __tablename__ = "archive_release_parts"
    __table_args__ = (
        CheckConstraint("part_index BETWEEN 1 AND 4", name="part_index_range"),
        UniqueConstraint("review_id", "part_index"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    review_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("archive_cards.review_id", ondelete="CASCADE")
    )
    part_index: Mapped[int]
    artist: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    year: Mapped[int | None]
    label: Mapped[str | None] = mapped_column(Text)
    dossier: Mapped[dict[str, object] | None] = mapped_column(JSONB(none_as_null=True))
    deadwax_version: Mapped[str] = mapped_column(String(64))
    cover_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("covers.id", ondelete="SET NULL")
    )
    cover: Mapped[Cover | None] = relationship()


class VkPost(Base):
    """A source VK post of the archive, kept with its original date and TipTap text."""

    __tablename__ = "vk_posts"

    vk_id: Mapped[str] = mapped_column(String(32), primary_key=True)

    # Canonical https://vk.com/wall<vk_id> URL, also for posts without a source URL.
    post_url: Mapped[str] = mapped_column(Text)
    published_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    signature: Mapped[str | None] = mapped_column(String(300))
    body: Mapped[dict[str, object]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    cards: Mapped[list[ArchiveCard]] = relationship(
        secondary="archive_card_posts",
        back_populates="posts",
    )


class ArchiveCardPost(Base):
    """Many-to-many link between archive cards and their source VK posts."""

    __tablename__ = "archive_card_posts"

    review_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("archive_cards.review_id", ondelete="CASCADE"),
        primary_key=True,
    )
    vk_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("vk_posts.vk_id", ondelete="CASCADE"),
        primary_key=True,
    )


class Dossier(Base):
    """The deadwax dossier collected for a review."""

    __tablename__ = "dossiers"

    review_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("reviews.id", ondelete="CASCADE"),
        primary_key=True,
    )

    # deadwax `Dossier.model_dump(mode="json")`.
    payload: Mapped[dict[str, object]] = mapped_column(JSONB)

    deadwax_version: Mapped[str] = mapped_column(String(32))

    # Ranked genre hashtags derived from the payload: name, hashtag, kind, weight, source_count.
    tag_suggestions: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB,
        default=list,
        server_default=text("'[]'::jsonb"),
    )

    generated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    review: Mapped[Review] = relationship(back_populates="dossier")


class Cover(Base):
    """A cover image candidate stored under the covers directory."""

    __tablename__ = "covers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    review_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("reviews.id", ondelete="CASCADE"),
        index=True,
    )
    origin: Mapped[str] = mapped_column(status_enum("cover_origin", COVER_ORIGINS))

    # deadwax source name for downloaded candidates.
    source: Mapped[str | None] = mapped_column(String(64))

    # Original URL, usable by Telegram as a link preview; uploads have none.
    public_url: Mapped[str | None] = mapped_column(Text)

    # Paths relative to the covers directory.
    path: Mapped[str] = mapped_column(String(255))
    thumbnail_path: Mapped[str | None] = mapped_column(String(255))

    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    # Image format before normalization to JPEG; NULL for rows that predate it.
    source_format: Mapped[str | None] = mapped_column(String(16))
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    review: Mapped[Review] = relationship(back_populates="covers", foreign_keys=[review_id])


class Channel(Base):
    """A Telegram channel or chat the bot publishes to."""

    __tablename__ = "channels"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    title: Mapped[str] = mapped_column(String(255))

    # Numeric chat ID or @username.
    chat_id: Mapped[str] = mapped_column(String(64))

    is_test: Mapped[bool] = mapped_column(Boolean, default=False)
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)


class Publication(Base):
    """One send of a review to a channel: published, scheduled, failed, or a test."""

    __tablename__ = "publications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    review_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("reviews.id", ondelete="CASCADE"),
        index=True,
    )

    # Deleting a channel keeps its publication history.
    channel_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("channels.id", ondelete="SET NULL"),
        index=True,
    )

    kind: Mapped[str] = mapped_column(status_enum("publication_kind", PUBLICATION_KINDS))
    mode: Mapped[str] = mapped_column(status_enum("post_mode", POST_MODES))
    message_id: Mapped[int | None] = mapped_column(Integer)
    silent: Mapped[bool] = mapped_column(Boolean, default=False)

    # Cover sent with the message; an update replaces the photo when the review's cover differs.
    cover_id: Mapped[str | None] = mapped_column(String(36))

    scheduled_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)

    # Set by the scheduler before it sends, so a scheduled post is never sent twice.
    claimed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    published_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    edited_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    review: Mapped[Review] = relationship(back_populates="publications")
    channel: Mapped[Channel | None] = relationship()


class AlbumCache(Base):
    """The complete track list of an album page, kept between runs."""

    __tablename__ = "album_cache"

    # Canonical album URL from `parse_album_url`.
    url: Mapped[str] = mapped_column(String(2048), primary_key=True)

    # List of tracks: id, position, title, duration_seconds, playable, uri.
    tracks: Mapped[list[dict[str, object]]] = mapped_column(JSONB)

    fetched_at: Mapped[datetime] = mapped_column(UTCDateTime)
