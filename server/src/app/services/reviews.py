import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from enum import Enum
from pathlib import Path
from typing import Final, Literal, Protocol, final

import structlog

from app.services.body import parse_body
from app.services.clock import Clock
from app.services.covers import Cover, CoverRepository, CoverStore
from app.services.errors import ConflictError, InvalidInputError, NotFoundError
from app.services.lookup import (
    CoverCandidate,
    DossierRepository,
    LookupResult,
    ReferenceLookup,
    StoredDossier,
    TagSuggestion,
)
from app.services.publications import ChannelRepository, Publication, PublicationRepository
from app.services.render import PostMode
from app.services.slugs import belongs_to, slug_base, unique_slug
from app.services.techpart import (
    TechField,
    TechPart,
    derive_tech,
    initial_tech,
    merge_tech,
    normalize_tech,
    rank_tags,
    reset_field,
)
from app.services.unit_of_work import UnitOfWork

type ReviewStatus = Literal["draft", "scheduled", "published", "missed", "archive"]
type LookupStatus = Literal["pending", "running", "done", "failed"]

# Longest file name kept as the source of an uploaded cover.
MAX_SOURCE_LENGTH: Final[int] = 64

INTERRUPTED: Final[str] = "Interrupted by a restart; run the lookup again"
NOT_STORED: Final[str] = "The lookup result could not be saved; run the lookup again"


class Unset(Enum):
    """Marker of a field left out of a partial update."""

    UNSET = "unset"


UNSET: Final[Unset] = Unset.UNSET


@final
@dataclass(frozen=True, slots=True)
class PostLink:
    """The link and date of a source VK post, without its text."""

    vk_id: str
    url: str
    published_at: datetime | None


def source_url(
    posts: Sequence[PostLink],
    playlists: Sequence[Mapping[str, object]],
) -> str | None:
    """Return the URL of the latest source post, else of the latest source playlist."""
    if posts:
        return max(
            posts,
            key=lambda post: (
                post.published_at or datetime.min.replace(tzinfo=UTC),
                post.vk_id,
            ),
        ).url
    urls = [
        (source.get("updated_at"), url)
        for source in sorted(playlists, key=lambda source: str(source.get("id", "")))
        if isinstance(url := source.get("url"), str) and url
    ]
    if urls:
        _, url = max(urls, key=lambda item: str(item[0] or ""))
        return url
    return None


@final
@dataclass(frozen=True, slots=True)
class ArchivePost:
    """A source VK post of an archive card, with its own date and text."""

    vk_id: str
    url: str
    published_at: datetime | None
    signature: str | None
    body: dict[str, object] | None


@final
@dataclass(frozen=True, slots=True)
class ArchiveRelease:
    """A catalog part of an archived review."""

    part_index: int
    artist: str
    title: str
    year: int | None
    label: str | None
    dossier: dict[str, object] | None
    cover: Cover | None

    @property
    def status(self) -> Literal["matched", "no_match"]:
        """Whether the imported part has a confirmed dossier."""
        return "matched" if self.dossier is not None else "no_match"


@final
@dataclass(frozen=True, slots=True)
class ArchiveMetadata:
    """Historical metadata of a review imported from the UYEBAR archive."""

    release_key: str
    published_at: datetime | None
    date_source: Literal["post", "playlist", "none"]
    date_reason: str | None
    posts: tuple[ArchivePost, ...] = ()
    source_playlists: tuple[dict[str, object], ...] = ()
    parts: tuple[ArchiveRelease, ...] = ()

    @property
    def vk_url(self) -> str | None:
        """Return the latest source post URL or the source playlist URL."""
        return source_url(
            [PostLink(post.vk_id, post.url, post.published_at) for post in self.posts],
            self.source_playlists,
        )


@final
@dataclass(frozen=True, slots=True)
class Review:
    """A review: the author's text, its tech part, cover, and reference lookup state."""

    id: str

    # Readable URL name from artist and title; fixed once the review is published.
    slug: str

    artist_query: str
    album_query: str
    status: ReviewStatus
    post_mode: PostMode

    # ProseMirror document, stored as given; rendering validates it.
    body: dict[str, object] | None

    tech: TechPart

    # Tech part last derived from the dossier; None until a lookup completes.
    tech_auto: TechPart | None

    cover_id: str | None
    lookup_status: LookupStatus
    lookup_error: str | None
    created_at: datetime
    updated_at: datetime

    # Channel publication, read along with the review; saving a review leaves it unchanged.
    publication: Publication | None = None

    # Hints of the author's query; every lookup of the review ranks matches by them.
    year_query: int | None = None
    label_query: str | None = None

    # Imported archive metadata; None for ordinary reviews.
    archive: ArchiveMetadata | None = None

    @property
    def is_multi_release(self) -> bool:
        """Whether the archive has several catalog releases."""
        return self.archive is not None and len(self.archive.parts) > 1


@final
@dataclass(frozen=True, slots=True)
class ReviewSummary:
    """A review as listed in the sidebar."""

    id: str
    artist: str
    album: str
    status: ReviewStatus
    lookup_status: LookupStatus
    updated_at: datetime
    cover_id: str | None
    year: int | None = None
    label: str | None = None


@final
@dataclass(frozen=True, slots=True)
class ReviewChanges:
    """A partial update of a review; `UNSET` fields stay unchanged."""

    body: dict[str, object] | Unset | None = UNSET
    tech: TechPart | Unset = UNSET
    post_mode: PostMode | Unset = UNSET
    cover_id: str | Unset | None = UNSET


class ReviewRepository(Protocol):
    """Store reviews within a unit of work."""

    async def add(self, review: Review) -> None:
        """Stage a new review."""
        ...

    async def get(self, review_id: str) -> Review | None:
        """Find a review by ID."""
        ...

    async def save(self, review: Review) -> None:
        """Overwrite a stored review with these values."""
        ...

    async def delete(self, review_id: str) -> bool:
        """Delete a review with its dossier and covers; report whether it existed."""
        ...

    async def summaries(self, status: ReviewStatus | None = None) -> list[ReviewSummary]:
        """List reviews, most recently updated first."""
        ...

    async def ids_with_lookup_status(self, status: LookupStatus) -> list[str]:
        """List the IDs of reviews whose lookup is in a state."""
        ...

    async def taken_slugs(self, base: str) -> set[str]:
        """Return the stored slugs equal to a base or to the base with a numeric suffix.

        Other transactions wait here until this one ends, so the slug chosen from the result
        stays free. Call it before writing anything else in the transaction.
        """
        ...


class ReviewUnitOfWork(UnitOfWork, Protocol):
    """One transaction over reviews, dossiers, and covers."""

    @property
    def reviews(self) -> ReviewRepository:
        """Reviews of this transaction."""
        ...

    @property
    def dossiers(self) -> DossierRepository:
        """Dossiers of this transaction."""
        ...

    @property
    def covers(self) -> CoverRepository:
        """Covers of this transaction."""
        ...

    @property
    def channels(self) -> ChannelRepository:
        """Channels of this transaction."""
        ...

    @property
    def publications(self) -> PublicationRepository:
        """Publications of this transaction."""
        ...


class JobQueue(Protocol):
    """Run reference lookups in the background."""

    def submit(self, review_id: str) -> None:
        """Queue the lookup of a review."""
        ...


class CoverCollection(Protocol):
    """Download the cover candidates of a lookup and attach them to a review."""

    async def collect(self, review_id: str, candidates: Sequence[CoverCandidate]) -> None:
        """Store the candidates as covers; never raise for a candidate that cannot be fetched."""
        ...


@final
class ReviewNotFoundError(NotFoundError):
    """No review has the requested ID."""

    def __init__(self, review_id: str) -> None:
        self.review_id = review_id
        super().__init__(f"Review {review_id} was not found")


@final
class CoverNotFoundError(NotFoundError):
    """No cover has the requested ID."""

    def __init__(self, cover_id: str) -> None:
        self.cover_id = cover_id
        super().__init__(f"Cover {cover_id} was not found")


def matches(summary: ReviewSummary, query: str) -> bool:
    """Whether the artist or album of a review contains every word of a search query."""
    haystack = f"{summary.artist} {summary.album}".casefold()
    return all(word in haystack for word in query.casefold().split())


def review_slug_base(review: Review) -> str:
    """Slug base of a review from its tech artist and title, else from its query."""
    return slug_base(
        review.tech.artist.strip() or review.artist_query,
        review.tech.title.strip() or review.album_query,
    )


async def assign_slug(repository: ReviewRepository, review: Review) -> Review:
    """Give an unpublished review the slug of its current artist and title, unique among all."""
    if review.status in {"published", "archive"}:
        return review
    base = review_slug_base(review)
    if review.slug and belongs_to(review.slug, base):
        return review
    taken = await repository.taken_slugs(base)
    taken.discard(review.slug)
    return replace(review, slug=unique_slug(base, taken))


@final
class ReviewService:
    """Use cases of reviews, their reference lookup, and their covers."""

    def __init__(  # noqa: PLR0913 - one injected port or collaborator per concern
        self,
        *,
        unit_of_work: Callable[[], ReviewUnitOfWork],
        lookup: ReferenceLookup,
        jobs: JobQueue,
        covers: CoverStore,
        clock: Clock,
        collector: CoverCollection | None = None,
    ) -> None:
        self._unit_of_work = unit_of_work
        self._lookup = lookup
        self._jobs = jobs
        self._covers = covers
        self._clock = clock
        self._collector = collector

    async def create(
        self,
        artist: str,
        album: str,
        *,
        year: int | None = None,
        label: str | None = None,
    ) -> Review:
        """Create a draft and queue its reference lookup."""
        artist, album = artist.strip(), album.strip()
        label = (label or "").strip() or None
        if not artist or not album:
            raise InvalidInputError("Artist and album must not be blank")
        now = self._clock.now()
        tech = initial_tech(artist, album, year, label)
        review = Review(
            id=str(uuid.uuid4()),
            slug="",
            artist_query=artist,
            album_query=album,
            status="draft",
            post_mode="caption",
            body=None,
            tech=tech,
            tech_auto=None,
            cover_id=None,
            lookup_status="pending",
            lookup_error=None,
            created_at=now,
            updated_at=now,
            year_query=year,
            label_query=label,
        )
        async with self._unit_of_work() as uow:
            review = await assign_slug(uow.reviews, review)
            await uow.reviews.add(review)
            await uow.commit()
        self._jobs.submit(review.id)
        return review

    async def list_reviews(
        self,
        status: ReviewStatus | None = None,
        query: str | None = None,
    ) -> list[ReviewSummary]:
        """List reviews by status and search words, most recently updated first."""
        async with self._unit_of_work() as uow:
            summaries = await uow.reviews.summaries(status)
        if query and query.strip():
            return [summary for summary in summaries if matches(summary, query)]
        return summaries

    async def get(self, review_id: str) -> Review:
        """Return a review."""
        async with self._unit_of_work() as uow:
            return await self._require(uow, review_id)

    async def update(self, review_id: str, changes: ReviewChanges) -> Review:
        """Apply a partial update of the body, tech part, post mode, or selected cover."""
        async with self._unit_of_work() as uow:
            review = await self._require(uow, review_id)
            updates: dict[str, object] = {}
            if not isinstance(changes.body, Unset):
                parse_body(changes.body)
                updates["body"] = changes.body
            if not isinstance(changes.tech, Unset):
                updates["tech"] = normalize_tech(changes.tech)
            if not isinstance(changes.post_mode, Unset):
                updates["post_mode"] = changes.post_mode
            if not isinstance(changes.cover_id, Unset):
                if review.is_multi_release:
                    raise ConflictError("The archive importer selects the covers of release parts")
                if changes.cover_id is not None:
                    await self._require_own_cover(uow, review_id, changes.cover_id)
                updates["cover_id"] = changes.cover_id
            review = replace(review, updated_at=self._clock.now(), **updates)  # type: ignore[arg-type]  # keys are Review fields
            review = await assign_slug(uow.reviews, review)
            await uow.reviews.save(review)
            await uow.commit()
        return review

    async def delete(self, review_id: str) -> None:
        """Delete a review with its dossier, covers, and cover files."""
        async with self._unit_of_work() as uow:
            if not await uow.reviews.delete(review_id):
                raise ReviewNotFoundError(review_id)
            await uow.commit()
        await self._covers.delete_review(review_id)

    async def refresh_lookup(self, review_id: str) -> Review:
        """Queue the reference lookup again; the author's tech edits are kept."""
        async with self._unit_of_work() as uow:
            review = await self._require(uow, review_id)
            if review.status == "archive":
                raise ConflictError("Archive lookups are run by the importer")
            if review.lookup_status in {"pending", "running"}:
                raise ConflictError("A lookup of this review is already queued or running")
            review = replace(review, lookup_status="pending", lookup_error=None)
            await uow.reviews.save(review)
            await uow.commit()
        self._jobs.submit(review_id)
        return review

    async def run_lookup(self, review_id: str) -> None:
        """Run a queued lookup: store the dossier and merge the tech part, or record the failure."""
        async with self._unit_of_work() as uow:
            review = await uow.reviews.get(review_id)
            if review is None or review.status == "archive":
                return
            await uow.reviews.save(replace(review, lookup_status="running", lookup_error=None))
            await uow.commit()

        try:
            result = await self._lookup.lookup(
                review.artist_query,
                review.album_query,
                year=review.year_query,
                label=review.label_query,
            )
        except Exception as exc:
            await self._record_failure(review_id, str(exc) or type(exc).__name__)
            raise

        try:
            await self._collect_covers(review_id, result.cover_candidates)
        except Exception:  # noqa: BLE001 - artwork is optional and the dossier is still usable
            structlog.get_logger().exception("lookup_cover_collection_failed", review_id=review_id)

        try:
            await self._store_result(review, result)
        except Exception:
            await self._record_failure(review_id, NOT_STORED)
            raise

    async def _store_result(self, review: Review, result: LookupResult) -> None:
        """Store the dossier of a finished lookup and merge it into the review."""
        auto = derive_tech(
            result,
            review.artist_query,
            review.album_query,
            review.year_query,
            review.label_query,
        )
        dossier = StoredDossier(
            payload=result.dossier_json,
            uyedig_version=result.uyedig_version,
            generated_at=self._clock.now(),
            tag_suggestions=rank_tags(result.tags),
        )
        async with self._unit_of_work() as uow:
            current = await uow.reviews.get(review.id)
            if current is None:
                return
            previous = current.tech_auto or initial_tech(
                current.artist_query,
                current.album_query,
                current.year_query,
                current.label_query,
            )
            merged = replace(
                current,
                tech=merge_tech(current.tech, previous, auto),
                tech_auto=auto,
                lookup_status="done",
                lookup_error=None,
                updated_at=self._clock.now(),
            )
            merged = await assign_slug(uow.reviews, merged)
            await uow.dossiers.put(review.id, dossier)
            await uow.reviews.save(merged)
            await uow.commit()

    async def _collect_covers(self, review_id: str, candidates: Sequence[CoverCandidate]) -> None:
        if self._collector is not None and candidates:
            await self._collector.collect(review_id, candidates)

    async def _record_failure(self, review_id: str, message: str) -> None:
        async with self._unit_of_work() as uow:
            review = await uow.reviews.get(review_id)
            if review is not None:
                await uow.reviews.save(
                    replace(review, lookup_status="failed", lookup_error=message)
                )
                await uow.commit()

    async def recover_lookups(self) -> None:
        """After a restart, queue pending lookups and fail those a stopped process left running."""
        async with self._unit_of_work() as uow:
            for review_id in await uow.reviews.ids_with_lookup_status("running"):
                review = await self._require(uow, review_id)
                await uow.reviews.save(
                    replace(review, lookup_status="failed", lookup_error=INTERRUPTED),
                )
            pending = await uow.reviews.ids_with_lookup_status("pending")
            await uow.commit()
        for review_id in pending:
            self._jobs.submit(review_id)

    async def get_dossier(self, review_id: str) -> StoredDossier:
        """Return the stored dossier of a review."""
        async with self._unit_of_work() as uow:
            await self._require(uow, review_id)
            dossier = await uow.dossiers.get(review_id)
        if dossier is None:
            raise NotFoundError(f"Review {review_id} has no dossier yet")
        return dossier

    async def tag_suggestions(self, review_id: str) -> tuple[TagSuggestion, ...]:
        """Return the ranked hashtags of the dossier; empty until a lookup completes."""
        async with self._unit_of_work() as uow:
            await self._require(uow, review_id)
            dossier = await uow.dossiers.get(review_id)
        return dossier.tag_suggestions if dossier is not None else ()

    async def reset_tech_field(self, review_id: str, field: TechField) -> Review:
        """Restore one tech field to its dossier value."""
        async with self._unit_of_work() as uow:
            review = await self._require(uow, review_id)
            if review.tech_auto is None:
                raise ConflictError("The review has no dossier values yet")
            review = replace(
                review,
                tech=reset_field(review.tech, review.tech_auto, field),
                updated_at=self._clock.now(),
            )
            review = await assign_slug(uow.reviews, review)
            await uow.reviews.save(review)
            await uow.commit()
        return review

    async def list_covers(self, review_id: str) -> list[Cover]:
        """List the cover candidates of a review."""
        async with self._unit_of_work() as uow:
            await self._require(uow, review_id)
            return await uow.covers.for_review(review_id)

    async def upload_cover(self, review_id: str, data: bytes, filename: str | None) -> Cover:
        """Store an uploaded cover; it becomes the selected one if none is selected."""
        async with self._unit_of_work() as uow:
            review = await self._require(uow, review_id)
            if review.is_multi_release:
                raise ConflictError("The archive importer selects the covers of release parts")

        cover_id = str(uuid.uuid4())
        image = await self._covers.save(review_id, cover_id, data)
        try:
            async with self._unit_of_work() as uow:
                review = await self._require(uow, review_id)
                existing = await uow.covers.for_review(review_id)
                cover = Cover(
                    id=cover_id,
                    review_id=review_id,
                    origin="upload",
                    source=Path(filename).name[:MAX_SOURCE_LENGTH] or None if filename else None,
                    public_url=None,
                    path=image.path,
                    thumbnail_path=image.thumbnail_path,
                    width=image.width,
                    height=image.height,
                    position=max((item.position for item in existing), default=-1) + 1,
                    source_format=image.source_format,
                )
                await uow.covers.add(cover)
                if review.cover_id is None:
                    await uow.reviews.save(
                        replace(review, cover_id=cover_id, updated_at=self._clock.now()),
                    )
                await uow.commit()
        except BaseException:
            await self._covers.delete(review_id, cover_id)
            raise
        return cover

    async def cover_file(self, cover_id: str, *, thumbnail: bool = False) -> Path:
        """Return the image or thumbnail file of a cover."""
        async with self._unit_of_work() as uow:
            cover = await uow.covers.get(cover_id)
        if cover is None:
            raise CoverNotFoundError(cover_id)
        path = cover.thumbnail_path if thumbnail else cover.path
        if path is None:
            raise NotFoundError(f"Cover {cover_id} has no thumbnail")
        return self._covers.locate(path)

    async def _require(self, uow: ReviewUnitOfWork, review_id: str) -> Review:
        review = await uow.reviews.get(review_id)
        if review is None:
            raise ReviewNotFoundError(review_id)
        return review

    async def _require_own_cover(
        self, uow: ReviewUnitOfWork, review_id: str, cover_id: str
    ) -> None:
        cover = await uow.covers.get(cover_id)
        if cover is None or cover.review_id != review_id:
            raise InvalidInputError(f"Cover {cover_id} does not belong to review {review_id}")
