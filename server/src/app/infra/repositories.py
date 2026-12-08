from collections.abc import Mapping
from types import TracebackType
from typing import TYPE_CHECKING, Final, Self, cast, final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.infra import models
from app.infra.db import SqlUnitOfWork
from app.services.covers import Cover, CoverOrigin
from app.services.lookup import StoredDossier, TagSuggestion
from app.services.reviews import LookupStatus, PostMode, Review, ReviewStatus, ReviewSummary
from app.services.techpart import LINK_SERVICES, LinkService, LinkSlot, TechPart

if TYPE_CHECKING:
    from app.services.covers import CoverRepository
    from app.services.lookup import DossierRepository
    from app.services.reviews import ReviewRepository

SERVICES: Final[Mapping[str, LinkService]] = {service: service for service in LINK_SERVICES}


def _text(value: object) -> str | None:
    return value if isinstance(value, str) else None


def _links(value: object) -> tuple[LinkSlot, ...]:
    stored: dict[LinkService, LinkSlot] = {}
    for item in value if isinstance(value, list) else []:
        if isinstance(item, dict) and (service := SERVICES.get(str(item.get("service")))):
            stored[service] = LinkSlot(service, _text(item.get("url")), item.get("enabled") is True)
    return tuple(stored.get(service, LinkSlot(service)) for service in LINK_SERVICES)


def tech_from_json(data: Mapping[str, object]) -> TechPart:
    """Read a stored tech part, filling absent fields and link slots with defaults."""
    year = data.get("year")
    tags = data.get("tags")
    return TechPart(
        artist=_text(data.get("artist")) or "",
        title=_text(data.get("title")) or "",
        year=year if isinstance(year, int) else None,
        label=_text(data.get("label")),
        tags=tuple(tag for tag in tags if isinstance(tag, str)) if isinstance(tags, list) else (),
        links=_links(data.get("links")),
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
    }


def review_from_row(row: models.Review) -> Review:
    """Map a review row to the service type."""
    return Review(
        id=row.id,
        artist_query=row.artist_query,
        album_query=row.album_query,
        status=cast("ReviewStatus", row.status),
        post_mode=cast("PostMode", row.post_mode),
        body=row.body,
        tech=tech_from_json(row.tech),
        tech_auto=tech_from_json(row.tech_auto) if row.tech_auto else None,
        cover_id=row.cover_id,
        lookup_status=cast("LookupStatus", row.lookup_status),
        lookup_error=row.lookup_error,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def write_review(row: models.Review, review: Review) -> None:
    """Copy service review values onto a row."""
    row.artist_query = review.artist_query
    row.album_query = review.album_query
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
    """Reviews in SQLite; implements `ReviewRepository`."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, review: Review) -> None:
        """Stage a new review."""
        row = models.Review(id=review.id)
        write_review(row, review)
        self._session.add(row)
        await self._session.flush()

    async def get(self, review_id: str) -> Review | None:
        """Find a review by ID."""
        row = await self._session.get(models.Review, review_id)
        return review_from_row(row) if row is not None else None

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
        statement = select(models.Review).order_by(
            models.Review.updated_at.desc(),
            models.Review.id,
        )
        if status is not None:
            statement = statement.where(models.Review.status == status)
        rows = (await self._session.scalars(statement)).all()
        return [
            ReviewSummary(
                id=row.id,
                artist=_text(row.tech.get("artist")) or row.artist_query,
                album=_text(row.tech.get("title")) or row.album_query,
                status=cast("ReviewStatus", row.status),
                lookup_status=cast("LookupStatus", row.lookup_status),
                updated_at=row.updated_at,
                cover_id=row.cover_id,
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


@final
class SqlDossierRepository:
    """Dossiers in SQLite; implements `DossierRepository`."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, review_id: str) -> StoredDossier | None:
        """Find the dossier of a review."""
        row = await self._session.get(models.Dossier, review_id)
        if row is None:
            return None
        return StoredDossier(
            payload=row.payload,
            deadwax_version=row.deadwax_version,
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
        row.deadwax_version = dossier.deadwax_version
        row.generated_at = dossier.generated_at
        row.tag_suggestions = [suggestion_to_json(item) for item in dossier.tag_suggestions]
        await self._session.flush()


@final
class SqlCoverRepository:
    """Cover records in SQLite; implements `CoverRepository`."""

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


@final
class SqlReviewUnitOfWork:
    """One SQLite transaction over reviews, dossiers, and covers; implements `ReviewUnitOfWork`."""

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
