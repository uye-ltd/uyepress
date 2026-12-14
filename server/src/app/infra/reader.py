from typing import final

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.infra import models
from app.infra.repositories import (
    SqlDossierRepository,
    SqlPublicationRepository,
    archive_from_row,
    cover_from_row,
    publication_from_row,
    review_from_row,
)
from app.services.covers import Cover
from app.services.lookup import StoredDossier
from app.services.publications import Publication
from app.services.reader import PublishedEntry


@final
class SqlPublishedReviews:
    """Visible reviews (published and archive) in Postgres, read-only."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def all(self) -> list[PublishedEntry]:
        """List every published review with its selected cover and channel post."""
        async with self._sessions() as session:
            rows = (
                await session.scalars(
                    select(models.Review)
                    .options(
                        selectinload(models.Review.cover),
                        selectinload(models.Review.archive).selectinload(models.ArchiveCard.posts),
                    )
                    .where(models.Review.status.in_(("published", "archive")))
                )
            ).all()
            publications = await self._current_publications(session, [row.id for row in rows])
            return [
                PublishedEntry(
                    review_from_row(row, publications.get(row.id), archive_from_row(row.archive)),
                    cover_from_row(row.cover) if row.cover is not None else None,
                )
                for row in rows
            ]

    async def find(self, slug: str) -> PublishedEntry | None:
        """Find a published review by slug."""
        async with self._sessions() as session:
            row = await self._visible(session, slug, include_parts=True)
            if row is None:
                return None
            publication = await SqlPublicationRepository(session).current(row.id)
            cover = await session.get(models.Cover, row.cover_id) if row.cover_id else None
            return PublishedEntry(
                review_from_row(
                    row, publication, archive_from_row(row.archive, include_parts=True)
                ),
                cover_from_row(cover) if cover is not None else None,
            )

    async def slug_of(self, review_id: str) -> str | None:
        """Return the slug of a published review by ID."""
        async with self._sessions() as session:
            statement = select(models.Review.slug).where(
                models.Review.id == review_id,
                models.Review.status.in_(("published", "archive")),
            )
            return (await session.scalars(statement)).first()

    async def dossier(self, slug: str) -> StoredDossier | None:
        """Return the dossier of a published review."""
        async with self._sessions() as session:
            row = await self._visible(session, slug)
            return await SqlDossierRepository(session).get(row.id) if row is not None else None

    async def cover(self, cover_id: str) -> Cover | None:
        """Find a visible review cover or a cover of one of its archive parts."""
        async with self._sessions() as session:
            statement = (
                select(models.Cover)
                .join(models.Review, models.Review.id == models.Cover.review_id)
                .where(
                    models.Cover.id == cover_id,
                    models.Review.status.in_(("published", "archive")),
                    or_(
                        models.Review.cover_id == models.Cover.id,
                        select(models.ArchiveReleasePart.id)
                        .where(
                            models.Review.status == "archive",
                            models.ArchiveReleasePart.review_id == models.Review.id,
                            models.ArchiveReleasePart.cover_id == models.Cover.id,
                        )
                        .exists(),
                    ),
                )
            )
            row = (await session.scalars(statement)).first()
            return cover_from_row(row) if row is not None else None

    @staticmethod
    async def _visible(
        session: AsyncSession, slug: str, *, include_parts: bool = False
    ) -> models.Review | None:
        statement = (
            select(models.Review)
            .options(selectinload(models.Review.archive).selectinload(models.ArchiveCard.posts))
            .where(
                models.Review.slug == slug,
                models.Review.status.in_(("published", "archive")),
            )
        )
        if include_parts:
            statement = statement.options(
                selectinload(models.Review.archive)
                .selectinload(models.ArchiveCard.parts)
                .selectinload(models.ArchiveReleasePart.cover)
            )
        return (await session.scalars(statement)).first()

    @staticmethod
    async def _current_publications(
        session: AsyncSession,
        review_ids: list[str],
    ) -> dict[str, Publication]:
        """Latest channel publication of each review, as `SqlPublicationRepository.current`."""
        statement = (
            select(models.Publication)
            .options(selectinload(models.Publication.channel))
            .where(
                models.Publication.review_id.in_(review_ids),
                models.Publication.kind == "channel",
            )
            .order_by(models.Publication.created_at.desc(), models.Publication.id)
        )
        current: dict[str, Publication] = {}
        for row in (await session.scalars(statement)).all():
            current.setdefault(row.review_id, publication_from_row(row))
        return current
