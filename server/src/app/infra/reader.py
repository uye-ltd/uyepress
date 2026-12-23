from typing import Final, final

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
    tech_record_from_json,
    vk_post_url,
)
from app.services.covers import Cover
from app.services.lookup import StoredDossier
from app.services.publications import Publication
from app.services.reader import CardArchive, CardSource, CoverRef, PublicStatus, PublishedEntry
from app.services.reviews import PostLink, source_url

VISIBLE: Final[tuple[PublicStatus, ...]] = ("published", "archive")


@final
class SqlPublishedReviews:
    """Visible reviews (published and archive) in Postgres, read-only."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def card_sources(self) -> list[CardSource]:
        """List the card values of every published review, without bodies and dossier values."""
        statement = (
            select(
                models.Review.id,
                models.Review.slug,
                models.Review.status,
                models.Review.artist_query,
                models.Review.album_query,
                models.Review.tech,
                models.Review.updated_at,
                models.Cover.id.label("cover_id"),
                models.Cover.width,
                models.Cover.height,
                models.Cover.thumbnail_path,
                models.ArchiveCard.review_id.label("archive_id"),
                models.ArchiveCard.published_at,
                models.ArchiveCard.source_playlists,
            )
            .outerjoin(models.Cover, models.Cover.id == models.Review.cover_id)
            .outerjoin(models.ArchiveCard, models.ArchiveCard.review_id == models.Review.id)
            .where(models.Review.status.in_(VISIBLE))
        )
        async with self._sessions() as session:
            rows = (await session.execute(statement)).all()
            posts = await self._post_links(session)
            publications = await self._current_publications(session)
        return [
            CardSource(
                id=row.id,
                slug=row.slug,
                status=row.status,
                artist_query=row.artist_query,
                album_query=row.album_query,
                **tech_record_from_json(row.tech)._asdict(),
                updated_at=row.updated_at,
                cover=CoverRef(row.cover_id, row.width, row.height, row.thumbnail_path is not None)
                if row.cover_id is not None
                else None,
                publication=publications.get(row.id),
                archive=CardArchive(
                    row.published_at, source_url(posts.get(row.id, ()), row.source_playlists)
                )
                if row.archive_id is not None
                else None,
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
                models.Review.status.in_(VISIBLE),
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
                    models.Review.status.in_(VISIBLE),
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
                models.Review.status.in_(VISIBLE),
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
    async def _post_links(session: AsyncSession) -> dict[str, list[PostLink]]:
        """Links of the source VK posts of each visible review."""
        statement = (
            select(
                models.ArchiveCardPost.review_id,
                models.VkPost.vk_id,
                models.VkPost.post_url,
                models.VkPost.published_at,
            )
            .join(models.VkPost, models.VkPost.vk_id == models.ArchiveCardPost.vk_id)
            .join(models.Review, models.Review.id == models.ArchiveCardPost.review_id)
            .where(models.Review.status.in_(VISIBLE))
        )
        links: dict[str, list[PostLink]] = {}
        for review_id, vk_id, post_url, published_at in (await session.execute(statement)).all():
            links.setdefault(review_id, []).append(
                PostLink(vk_id, vk_post_url(vk_id, post_url), published_at)
            )
        return links

    @staticmethod
    async def _current_publications(session: AsyncSession) -> dict[str, Publication]:
        """Latest channel publication of each visible review.

        Chooses the same one as `SqlPublicationRepository.current`.
        """
        statement = (
            select(models.Publication)
            .options(selectinload(models.Publication.channel))
            .join(models.Review, models.Review.id == models.Publication.review_id)
            .where(
                models.Review.status.in_(VISIBLE),
                models.Publication.kind == "channel",
            )
            .order_by(models.Publication.created_at.desc(), models.Publication.id)
        )
        current: dict[str, Publication] = {}
        for row in (await session.scalars(statement)).all():
            current.setdefault(row.review_id, publication_from_row(row))
        return current
