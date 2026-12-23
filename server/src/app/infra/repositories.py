import zlib
from collections.abc import Mapping
from datetime import datetime
from types import TracebackType
from typing import TYPE_CHECKING, Final, Literal, NamedTuple, Self, cast, final

from sqlalchemy import CursorResult, Select, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.infra import models
from app.infra.db import SqlUnitOfWork
from app.services.covers import Cover, CoverOrigin
from app.services.lookup import StoredDossier, TagSuggestion
from app.services.publications import Channel, Publication, PublicationKind
from app.services.render import PostMode
from app.services.reviews import (
    ArchiveMetadata,
    ArchivePost,
    ArchiveRelease,
    LookupStatus,
    Review,
    ReviewStatus,
    ReviewSummary,
)
from app.services.slugs import belongs_to
from app.services.techpart import LINK_SERVICES, ExtraLink, LinkService, LinkSlot, TechPart

if TYPE_CHECKING:
    from app.services.covers import CoverRepository
    from app.services.lookup import DossierRepository
    from app.services.publications import ChannelRepository, PublicationRepository
    from app.services.reviews import ReviewRepository

# Transaction-level advisory lock key held from choosing a review slug until commit.
SLUG_LOCK: Final[int] = zlib.crc32(b"uyepress:review-slug")

SERVICES: Final[Mapping[str, LinkService]] = {service: service for service in LINK_SERVICES}


def _text(value: object) -> str | None:
    return value if isinstance(value, str) else None


def _year(value: object) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _links(value: object) -> tuple[LinkSlot, ...]:
    stored: dict[LinkService, LinkSlot] = {}
    for item in value if isinstance(value, list) else []:
        if isinstance(item, dict) and (service := SERVICES.get(str(item.get("service")))):
            stored[service] = LinkSlot(service, _text(item.get("url")), item.get("enabled") is True)
    return tuple(stored.get(service, LinkSlot(service)) for service in LINK_SERVICES)


def _extra_links(value: object) -> tuple[ExtraLink, ...]:
    links: list[ExtraLink] = []
    for item in value if isinstance(value, list) else []:
        if not isinstance(item, dict):
            continue
        name, url = _text(item.get("name")), _text(item.get("url"))
        if name and url:
            links.append(ExtraLink(name, url, item.get("enabled") is not False))
    return tuple(links)


@final
class TechRecord(NamedTuple):
    """The record fields of a tech part, without its links."""

    artist: str
    title: str
    year: int | None
    label: str | None
    tags: tuple[str, ...]


def tech_record_from_json(data: Mapping[str, object]) -> TechRecord:
    """Read the record fields of a stored tech part, filling absent ones with defaults."""
    year = data.get("year")
    tags = data.get("tags")
    return TechRecord(
        artist=_text(data.get("artist")) or "",
        title=_text(data.get("title")) or "",
        year=year if isinstance(year, int) else None,
        label=_text(data.get("label")),
        tags=tuple(tag for tag in tags if isinstance(tag, str)) if isinstance(tags, list) else (),
    )


def tech_from_json(data: Mapping[str, object]) -> TechPart:
    """Read a stored tech part, filling absent fields and link slots with defaults."""
    return TechPart(
        *tech_record_from_json(data),
        links=_links(data.get("links")),
        extra_links=_extra_links(data.get("extra_links")),
    )


def tech_to_json(tech: TechPart) -> dict[str, object]:
    """Serialize a tech part for its JSON column."""
    return {
        "artist": tech.artist,
        "title": tech.title,
        "year": tech.year,
        "label": tech.label,
        "tags": list(tech.tags),
        "links": [
            {"service": slot.service, "url": slot.url, "enabled": slot.enabled}
            for slot in tech.links
        ],
        "extra_links": [
            {"name": link.name, "url": link.url, "enabled": link.enabled}
            for link in tech.extra_links
        ],
    }


def vk_post_url(vk_id: str, post_url: str) -> str:
    """Return the stored URL of a VK post, else its canonical one."""
    return post_url or f"https://vk.com/wall{vk_id}"


def archive_from_row(
    row: models.ArchiveCard | None, *, include_parts: bool = False
) -> ArchiveMetadata | None:
    """Map archive metadata and its source posts to the service type."""
    if row is None:
        return None
    posts = tuple(
        ArchivePost(
            vk_id=post.vk_id,
            url=vk_post_url(post.vk_id, post.post_url),
            published_at=post.published_at,
            signature=post.signature,
            body=post.body,
        )
        for post in row.posts
    )
    return ArchiveMetadata(
        release_key=row.release_key,
        published_at=row.published_at,
        date_source=cast("Literal['post', 'playlist', 'none']", row.date_source),
        date_reason=row.date_reason,
        posts=posts,
        source_playlists=tuple(row.source_playlists),
        parts=tuple(
            ArchiveRelease(
                part_index=part.part_index,
                artist=part.artist,
                title=part.title,
                year=part.year,
                label=part.label,
                dossier=part.dossier,
                cover=cover_from_row(part.cover) if part.cover is not None else None,
            )
            for part in (row.parts if include_parts else ())
        ),
    )


def review_from_row(
    row: models.Review,
    publication: Publication | None = None,
    archive: ArchiveMetadata | None = None,
) -> Review:
    """Map a review row to the service type."""
    return Review(
        id=row.id,
        slug=row.slug,
        artist_query=row.artist_query,
        album_query=row.album_query,
        year_query=row.year_query,
        label_query=row.label_query,
        status=cast("ReviewStatus", row.status),
        archive=archive,
        post_mode=cast("PostMode", row.post_mode),
        body=row.body,
        tech=tech_from_json(row.tech),
        tech_auto=tech_from_json(row.tech_auto) if row.tech_auto else None,
        cover_id=row.cover_id,
        lookup_status=cast("LookupStatus", row.lookup_status),
        lookup_error=row.lookup_error,
        created_at=row.created_at,
        updated_at=row.updated_at,
        publication=publication,
    )


def write_review(row: models.Review, review: Review) -> None:
    """Copy service review values onto a row."""
    row.slug = review.slug
    row.artist_query = review.artist_query
    row.album_query = review.album_query
    row.year_query = review.year_query
    row.label_query = review.label_query
    row.status = review.status
    row.post_mode = review.post_mode
    row.body = review.body
    row.tech = tech_to_json(review.tech)
    row.tech_auto = tech_to_json(review.tech_auto) if review.tech_auto is not None else {}
    row.cover_id = review.cover_id
    row.lookup_status = review.lookup_status
    row.lookup_error = review.lookup_error
    row.created_at = review.created_at
    row.updated_at = review.updated_at


def cover_from_row(row: models.Cover) -> Cover:
    """Map a cover row to the service type."""
    return Cover(
        id=row.id,
        review_id=row.review_id,
        origin=cast("CoverOrigin", row.origin),
        source=row.source,
        public_url=row.public_url,
        path=row.path,
        thumbnail_path=row.thumbnail_path,
        width=row.width,
        height=row.height,
        position=row.position,
        source_format=row.source_format,
    )


def suggestion_from_json(data: Mapping[str, object]) -> TagSuggestion:
    """Read a stored tag suggestion."""
    weight = data.get("weight")
    count = data.get("source_count")
    return TagSuggestion(
        name=_text(data.get("name")) or "",
        hashtag=_text(data.get("hashtag")) or "",
        kind=_text(data.get("kind")) or "",
        weight=float(weight) if isinstance(weight, int | float) else None,
        source_count=count if isinstance(count, int) else 0,
    )


def suggestion_to_json(suggestion: TagSuggestion) -> dict[str, object]:
    """Serialize a tag suggestion."""
    return {
        "name": suggestion.name,
        "hashtag": suggestion.hashtag,
        "kind": suggestion.kind,
        "weight": suggestion.weight,
        "source_count": suggestion.source_count,
    }


@final
class SqlReviewRepository:
    """Reviews in Postgres; implements `ReviewRepository`."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, review: Review) -> None:
        """Stage a new review."""
        row = models.Review(id=review.id)
        write_review(row, review)
        self._session.add(row)
        await self._session.flush()

    async def get(self, review_id: str) -> Review | None:
        """Find a review by ID, with its channel publication."""
        row = await self._session.get(
            models.Review,
            review_id,
            options=[
                selectinload(models.Review.archive).selectinload(models.ArchiveCard.posts),
                selectinload(models.Review.archive)
                .selectinload(models.ArchiveCard.parts)
                .selectinload(models.ArchiveReleasePart.cover),
            ],
        )
        if row is None:
            return None
        return review_from_row(
            row,
            await SqlPublicationRepository(self._session).current(row.id),
            archive_from_row(row.archive, include_parts=True),
        )

    async def save(self, review: Review) -> None:
        """Overwrite a stored review with these values."""
        row = await self._session.get(models.Review, review.id)
        if row is None:
            raise LookupError(f"Review {review.id} does not exist")
        write_review(row, review)
        await self._session.flush()

    async def delete(self, review_id: str) -> bool:
        """Delete a review with its dossier and covers; report whether it existed."""
        row = await self._session.get(models.Review, review_id)
        if row is None:
            return False
        await self._session.delete(row)
        await self._session.flush()
        return True

    async def summaries(self, status: ReviewStatus | None = None) -> list[ReviewSummary]:
        """List reviews, most recently updated first."""
        statement = select(
            models.Review.id,
            models.Review.artist_query,
            models.Review.album_query,
            models.Review.status,
            models.Review.lookup_status,
            models.Review.updated_at,
            models.Review.cover_id,
            models.Review.tech,
        ).order_by(
            models.Review.updated_at.desc(),
            models.Review.id,
        )
        if status is not None:
            statement = statement.where(models.Review.status == status)
        rows = (await self._session.execute(statement)).all()
        return [
            ReviewSummary(
                id=row.id,
                artist=_text(row.tech.get("artist")) or row.artist_query,
                album=_text(row.tech.get("title")) or row.album_query,
                status=cast("ReviewStatus", row.status),
                lookup_status=cast("LookupStatus", row.lookup_status),
                updated_at=row.updated_at,
                cover_id=row.cover_id,
                year=_year(row.tech.get("year")),
                label=_text(row.tech.get("label")),
            )
            for row in rows
        ]

    async def ids_with_lookup_status(self, status: LookupStatus) -> list[str]:
        """List the IDs of reviews whose lookup is in a state, oldest first."""
        statement = (
            select(models.Review.id)
            .where(models.Review.lookup_status == status)
            .order_by(models.Review.created_at)
        )
        return list((await self._session.scalars(statement)).all())

    async def taken_slugs(self, base: str) -> set[str]:
        """Return the stored slugs equal to a base or to the base with a suffix.

        The advisory lock makes choosing a slug and committing it one step across transactions.
        """
        await self._session.execute(select(func.pg_advisory_xact_lock(SLUG_LOCK)))
        statement = select(models.Review.slug).where(
            or_(models.Review.slug == base, models.Review.slug.startswith(f"{base}-")),
        )
        slugs = (await self._session.scalars(statement)).all()
        return {slug for slug in slugs if belongs_to(slug, base)}


@final
class SqlDossierRepository:
    """Dossiers in Postgres; implements `DossierRepository`."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, review_id: str) -> StoredDossier | None:
        """Find the dossier of a review."""
        row = await self._session.get(models.Dossier, review_id)
        if row is None:
            return None
        return StoredDossier(
            payload=row.payload,
            uyedig_version=row.uyedig_version,
            generated_at=row.generated_at,
            tag_suggestions=tuple(suggestion_from_json(item) for item in row.tag_suggestions),
        )

    async def put(self, review_id: str, dossier: StoredDossier) -> None:
        """Insert or replace the dossier of a review."""
        row = await self._session.get(models.Dossier, review_id)
        if row is None:
            row = models.Dossier(review_id=review_id)
            self._session.add(row)
        row.payload = dossier.payload
        row.uyedig_version = dossier.uyedig_version
        row.generated_at = dossier.generated_at
        row.tag_suggestions = [suggestion_to_json(item) for item in dossier.tag_suggestions]
        await self._session.flush()


@final
class SqlCoverRepository:
    """Cover records in Postgres; implements `CoverRepository`."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, cover: Cover) -> None:
        """Stage a new cover."""
        self._session.add(
            models.Cover(
                id=cover.id,
                review_id=cover.review_id,
                origin=cover.origin,
                source=cover.source,
                public_url=cover.public_url,
                path=cover.path,
                thumbnail_path=cover.thumbnail_path,
                width=cover.width,
                height=cover.height,
                position=cover.position,
                source_format=cover.source_format,
            ),
        )
        await self._session.flush()

    async def get(self, cover_id: str) -> Cover | None:
        """Find a cover by ID."""
        row = await self._session.get(models.Cover, cover_id)
        return cover_from_row(row) if row is not None else None

    async def for_review(self, review_id: str) -> list[Cover]:
        """List the covers of a review by position."""
        statement = (
            select(models.Cover)
            .where(models.Cover.review_id == review_id)
            .order_by(models.Cover.position, models.Cover.created_at)
        )
        return [cover_from_row(row) for row in (await self._session.scalars(statement)).all()]


def channel_from_row(row: models.Channel) -> Channel:
    """Map a channel row to the service type."""
    return Channel(
        id=row.id,
        title=row.title,
        chat_id=row.chat_id,
        is_test=row.is_test,
        position=row.position,
        created_at=row.created_at,
    )


def publication_from_row(row: models.Publication) -> Publication:
    """Map a publication row, with the title and chat ID of its channel, to the service type."""
    return Publication(
        id=row.id,
        review_id=row.review_id,
        channel_id=row.channel_id,
        kind=cast("PublicationKind", row.kind),
        mode=cast("PostMode", row.mode),
        silent=row.silent,
        created_at=row.created_at,
        message_id=row.message_id,
        cover_id=row.cover_id,
        scheduled_at=row.scheduled_at,
        claimed_at=row.claimed_at,
        published_at=row.published_at,
        edited_at=row.edited_at,
        error=row.error,
        channel_title=row.channel.title if row.channel is not None else None,
        chat_id=row.channel.chat_id if row.channel is not None else None,
    )


def write_publication(row: models.Publication, publication: Publication) -> None:
    """Copy service publication values onto a row."""
    row.review_id = publication.review_id
    row.channel_id = publication.channel_id
    row.kind = publication.kind
    row.mode = publication.mode
    row.silent = publication.silent
    row.created_at = publication.created_at
    row.message_id = publication.message_id
    row.cover_id = publication.cover_id
    row.scheduled_at = publication.scheduled_at
    row.claimed_at = publication.claimed_at
    row.published_at = publication.published_at
    row.edited_at = publication.edited_at
    row.error = publication.error


@final
class SqlChannelRepository:
    """Channels in Postgres; implements `ChannelRepository`."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_all(self) -> list[Channel]:
        """List channels by position."""
        statement = select(models.Channel).order_by(
            models.Channel.position,
            models.Channel.created_at,
        )
        return [channel_from_row(row) for row in (await self._session.scalars(statement)).all()]

    async def get(self, channel_id: str) -> Channel | None:
        """Find a channel by ID."""
        row = await self._session.get(models.Channel, channel_id)
        return channel_from_row(row) if row is not None else None

    async def add(self, channel: Channel) -> None:
        """Stage a new channel."""
        row = models.Channel(id=channel.id)
        self._write(row, channel)
        self._session.add(row)
        await self._session.flush()

    async def save(self, channel: Channel) -> None:
        """Overwrite a stored channel."""
        row = await self._session.get(models.Channel, channel.id)
        if row is None:
            raise LookupError(f"Channel {channel.id} does not exist")
        self._write(row, channel)
        await self._session.flush()

    async def delete(self, channel_id: str) -> bool:
        """Delete a channel, keeping its publications; report whether it existed."""
        row = await self._session.get(models.Channel, channel_id)
        if row is None:
            return False
        await self._session.delete(row)
        await self._session.flush()
        return True

    @staticmethod
    def _write(row: models.Channel, channel: Channel) -> None:
        row.title = channel.title
        row.chat_id = channel.chat_id
        row.is_test = channel.is_test
        row.position = channel.position
        row.created_at = channel.created_at


@final
class SqlPublicationRepository:
    """Publications in Postgres; implements `PublicationRepository`."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, publication: Publication) -> None:
        """Stage a new publication."""
        row = models.Publication(id=publication.id)
        write_publication(row, publication)
        self._session.add(row)
        await self._session.flush()

    async def save(self, publication: Publication) -> None:
        """Overwrite a stored publication."""
        row = await self._session.get(models.Publication, publication.id)
        if row is None:
            raise LookupError(f"Publication {publication.id} does not exist")
        write_publication(row, publication)
        await self._session.flush()

    async def delete(self, publication_id: str) -> None:
        """Delete a publication."""
        row = await self._session.get(models.Publication, publication_id)
        if row is not None:
            await self._session.delete(row)
            await self._session.flush()

    async def current(self, review_id: str) -> Publication | None:
        """Return the channel publication of a review, the latest if there are several."""
        statement = (
            select(models.Publication)
            .options(selectinload(models.Publication.channel))
            .where(models.Publication.review_id == review_id, models.Publication.kind == "channel")
            .order_by(models.Publication.created_at.desc(), models.Publication.id)
            .limit(1)
        )
        row = (await self._session.scalars(statement)).first()
        return publication_from_row(row) if row is not None else None

    async def due(self, now: datetime) -> list[Publication]:
        """List unclaimed channel publications of scheduled reviews due by now, oldest first."""
        statement = (
            self._pending()
            .where(
                models.Publication.scheduled_at <= now,
                models.Publication.claimed_at.is_(None),
            )
            .order_by(models.Publication.scheduled_at, models.Publication.id)
        )
        return [publication_from_row(row) for row in (await self._session.scalars(statement)).all()]

    async def claim(self, publication_id: str, now: datetime) -> bool:
        """Mark an unclaimed publication as being sent; report whether this call claimed it."""
        statement = (
            update(models.Publication)
            .where(
                models.Publication.id == publication_id,
                models.Publication.claimed_at.is_(None),
                models.Publication.published_at.is_(None),
            )
            .values(claimed_at=now)
            .execution_options(synchronize_session=False)
        )
        result = cast("CursorResult[object]", await self._session.execute(statement))
        return result.rowcount == 1

    async def interrupted(self) -> list[Publication]:
        """List claimed channel publications of scheduled reviews that never finished."""
        statement = self._pending().where(models.Publication.claimed_at.is_not(None))
        return [publication_from_row(row) for row in (await self._session.scalars(statement)).all()]

    @staticmethod
    def _pending() -> Select[models.Publication]:
        return (
            select(models.Publication)
            .options(selectinload(models.Publication.channel))
            .join(models.Review, models.Review.id == models.Publication.review_id)
            .where(
                models.Review.status == "scheduled",
                models.Publication.kind == "channel",
                models.Publication.published_at.is_(None),
                models.Publication.error.is_(None),
            )
        )


@final
class SqlReviewUnitOfWork:
    """One Postgres transaction over reviews and their records; implements `ReviewUnitOfWork`."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._unit = SqlUnitOfWork(sessions)

    @property
    def reviews(self) -> ReviewRepository:
        """Reviews of this transaction."""
        return SqlReviewRepository(self._unit.session)

    @property
    def dossiers(self) -> DossierRepository:
        """Dossiers of this transaction."""
        return SqlDossierRepository(self._unit.session)

    @property
    def covers(self) -> CoverRepository:
        """Covers of this transaction."""
        return SqlCoverRepository(self._unit.session)

    @property
    def channels(self) -> ChannelRepository:
        """Channels of this transaction."""
        return SqlChannelRepository(self._unit.session)

    @property
    def publications(self) -> PublicationRepository:
        """Publications of this transaction."""
        return SqlPublicationRepository(self._unit.session)

    async def __aenter__(self) -> Self:
        await self._unit.__aenter__()
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await self._unit.__aexit__(exc_type, exc, traceback)

    async def commit(self) -> None:
        """Commit the current transaction."""
        await self._unit.commit()

    async def rollback(self) -> None:
        """Roll back the current transaction."""
        await self._unit.rollback()
