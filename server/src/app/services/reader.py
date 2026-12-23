import base64
import binascii
import json
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Final, Literal, Protocol, assert_never, final

from app.services.albums import AlbumService, AlbumSource, AlbumTracks, parse_album_url
from app.services.body import parse_body
from app.services.covers import Cover, CoverStore
from app.services.errors import InvalidInputError, NotFoundError, ServiceError
from app.services.lookup import StoredDossier
from app.services.publications import Publication
from app.services.render import Entity, render_body
from app.services.reviews import ArchiveRelease, Review

type ReaderSort = Literal["newest", "year", "az"]
type RelatedKind = Literal["artist", "label", "tags"]
type PublicStatus = Literal["published", "archive"]
type SortKey = list[object]

DEFAULT_PAGE_SIZE: Final[int] = 24
MAX_PAGE_SIZE: Final[int] = 100
RELATED_LIMIT: Final[int] = 6
ALBUM_SERVICES: Final[tuple[AlbumSource, ...]] = ("spotify", "bandcamp")


@final
class PublishedReviewNotFoundError(NotFoundError):
    """No published review has the requested slug or ID; drafts look the same."""

    def __init__(self, key: str) -> None:
        self.key = key
        super().__init__(f"Review {key} was not found")


@final
class InvalidCursorError(InvalidInputError):
    """The cursor was not issued for this sort order."""

    def __init__(self) -> None:
        super().__init__("The cursor is invalid; start from the first page")


@final
@dataclass(frozen=True, slots=True)
class CoverRef:
    """The selected cover of a published review."""

    id: str
    width: int
    height: int
    has_thumbnail: bool


@final
@dataclass(frozen=True, slots=True)
class PublishedCard:
    """A published review as listed: the record, its cover, and its Telegram post."""

    id: str
    slug: str
    artist: str
    title: str
    year: int | None
    label: str | None
    tags: tuple[str, ...]
    cover: CoverRef | None
    published_at: datetime | None
    status: PublicStatus
    vk_url: str | None
    channel_title: str | None
    message_url: str | None


@final
@dataclass(frozen=True, slots=True)
class PublicLink:
    """A link shown under a review: a streaming service or a source the author added."""

    name: str
    url: str


@final
@dataclass(frozen=True, slots=True)
class AlbumRef:
    """An album page the player can list tracks of."""

    service: AlbumSource
    url: str


@final
@dataclass(frozen=True, slots=True)
class PublishedPost:
    """One source VK post of an archive card, rendered for the public page."""

    vk_id: str
    url: str
    published_at: datetime | None
    signature: str | None
    text: str
    entities: tuple[Entity, ...]


@final
@dataclass(frozen=True, slots=True)
class PublishedReview:
    """A published review with its rendered text, links, and playable albums."""

    card: PublishedCard
    text: str
    entities: tuple[Entity, ...]
    links: tuple[PublicLink, ...]
    albums: tuple[AlbumRef, ...]
    posts: tuple[PublishedPost, ...] = ()
    parts: tuple[ArchiveRelease, ...] = ()


@final
@dataclass(frozen=True, slots=True)
class PublishedEntry:
    """A stored published review with its selected cover."""

    review: Review
    cover: Cover | None


@final
@dataclass(frozen=True, slots=True)
class CardArchive:
    """The archive date and VK link shown on a card."""

    published_at: datetime | None
    vk_url: str | None


@final
@dataclass(frozen=True, slots=True)
class CardSource:
    """The stored values a list card is built from, without texts and dossier values."""

    id: str
    slug: str
    status: PublicStatus
    artist_query: str
    album_query: str

    # Tech part values as the author left them.
    artist: str
    title: str
    year: int | None
    label: str | None
    tags: tuple[str, ...]

    updated_at: datetime
    cover: CoverRef | None
    publication: Publication | None
    archive: CardArchive | None


@final
@dataclass(frozen=True, slots=True)
class ReaderQuery:
    """Filters, order, and page of the public list."""

    q: str | None = None
    tags: tuple[str, ...] = ()
    decade: int | None = None
    year: int | None = None
    sort: ReaderSort = "newest"
    cursor: str | None = None
    limit: int = DEFAULT_PAGE_SIZE


@final
@dataclass(frozen=True, slots=True)
class TagCount:
    """How many listed reviews carry a hashtag."""

    tag: str
    count: int


@final
@dataclass(frozen=True, slots=True)
class YearCount:
    """How many listed reviews fall in a decade or a year."""

    value: int
    count: int


@final
@dataclass(frozen=True, slots=True)
class ReaderPage:
    """One page of published reviews with the facets of the whole filtered list."""

    items: tuple[PublishedCard, ...]
    total: int
    next_cursor: str | None
    tags: tuple[TagCount, ...]
    decades: tuple[YearCount, ...]
    years: tuple[YearCount, ...]


@final
@dataclass(frozen=True, slots=True)
class RelatedGroup:
    """Other published reviews that share the artist, the label, or hashtags."""

    kind: RelatedKind
    reviews: tuple[PublishedCard, ...]


class PublishedReviews(Protocol):
    """Read published reviews only."""

    async def card_sources(self) -> list[CardSource]:
        """List the card values of every published review."""
        ...

    async def find(self, slug: str) -> PublishedEntry | None:
        """Find a published review by slug."""
        ...

    async def slug_of(self, review_id: str) -> str | None:
        """Return the slug of a published review by ID."""
        ...

    async def dossier(self, slug: str) -> StoredDossier | None:
        """Return the dossier of a published review."""
        ...

    async def cover(self, cover_id: str) -> Cover | None:
        """Find a cover that a published review has selected."""
        ...


def card_source(entry: PublishedEntry) -> CardSource:
    """Take the card values of a fully loaded review."""
    review, cover, archive = entry.review, entry.cover, entry.review.archive
    return CardSource(
        id=review.id,
        slug=review.slug,
        status="archive" if review.status == "archive" else "published",
        artist_query=review.artist_query,
        album_query=review.album_query,
        artist=review.tech.artist,
        title=review.tech.title,
        year=review.tech.year,
        label=review.tech.label,
        tags=review.tech.tags,
        updated_at=review.updated_at,
        cover=CoverRef(cover.id, cover.width, cover.height, cover.has_thumbnail) if cover else None,
        publication=review.publication,
        archive=CardArchive(archive.published_at, archive.vk_url) if archive is not None else None,
    )


def card_of(source: CardSource) -> PublishedCard:
    """Build the list card of a visible review."""
    publication = source.publication
    archive = source.archive if source.status == "archive" else None
    if archive is not None:
        published_at = archive.published_at
        channel_title = message_url = None
    else:
        published_at = (
            publication.published_at if publication is not None else None
        ) or source.updated_at
        channel_title = publication.channel_title if publication is not None else None
        message_url = publication.message_url if publication is not None else None
    return PublishedCard(
        id=source.id,
        slug=source.slug,
        artist=source.artist.strip() or source.artist_query,
        title=source.title.strip() or source.album_query,
        year=source.year,
        label=(source.label or "").strip() or None,
        tags=source.tags,
        cover=source.cover,
        published_at=published_at,
        status=source.status,
        vk_url=archive.vk_url if archive is not None else None,
        channel_title=channel_title,
        message_url=message_url,
    )


def public_links(review: Review) -> tuple[PublicLink, ...]:
    """The links of the post: enabled service slots, then enabled added sources."""
    slots = [
        PublicLink(slot.service, slot.url)
        for slot in review.tech.links
        if slot.enabled and slot.url
    ]
    extras = [PublicLink(link.name, link.url) for link in review.tech.extra_links if link.enabled]
    return (*slots, *extras)


def album_refs(review: Review) -> tuple[AlbumRef, ...]:
    """Album pages of the Spotify and Bandcamp slots, as the admin player finds them."""
    if review.is_multi_release:
        return ()
    refs: list[AlbumRef] = []
    for slot in review.tech.links:
        if slot.service not in ALBUM_SERVICES or not slot.url:
            continue
        try:
            link = parse_album_url(slot.url)
        except ServiceError:
            continue
        if link.service == slot.service:
            refs.append(AlbumRef(link.service, link.url))
    return tuple(refs)


def matches_words(card: PublishedCard, query: str | None) -> bool:
    """Whether artist, title, or label contain every word of the query."""
    if not query or not query.strip():
        return True
    haystack = f"{card.artist} {card.title} {card.label or ''}".casefold()
    return all(word in haystack for word in query.casefold().split())


def has_tags(card: PublishedCard, tags: Iterable[str]) -> bool:
    """Whether the review carries every hashtag, ignoring case."""
    own = {tag.casefold() for tag in card.tags}
    return all(tag.casefold().lstrip("#") in own for tag in tags)


def decade_of(year: int) -> int:
    """The decade of a year, such as 1990."""
    return year // 10 * 10


def in_years(card: PublishedCard, decade: int | None, year: int | None) -> bool:
    """Whether the record's year falls in the decade and equals the year, where given."""
    if decade is None and year is None:
        return True
    if card.year is None:
        return False
    return (decade is None or decade_of(card.year) == decade) and (
        year is None or card.year == year
    )


def sort_key(card: PublishedCard, sort: ReaderSort) -> SortKey:
    """A JSON-friendly key that orders cards ascending; undated cards come last."""
    undated = card.published_at is None
    newest = 0 if card.published_at is None else -int(card.published_at.timestamp() * 1_000_000)
    match sort:
        case "newest":
            return [undated, newest, card.id]
        case "year":
            return [card.year is None, -(card.year or 0), undated, newest, card.id]
        case "az":
            return [card.artist.casefold(), card.title.casefold(), card.id]
        case _:  # pragma: no cover
            assert_never(sort)


def encode_cursor(key: SortKey) -> str:
    """Encode the key of the last listed card."""
    return base64.urlsafe_b64encode(json.dumps(key).encode()).rstrip(b"=").decode()


def decode_cursor(cursor: str) -> SortKey:
    """Decode a cursor, or raise `InvalidCursorError`."""
    try:
        value = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)))
    except binascii.Error, ValueError:
        raise InvalidCursorError from None
    if not isinstance(value, list):
        raise InvalidCursorError
    return value


def after(key: SortKey, cursor: SortKey) -> bool:
    """Whether a key sorts after the cursor."""
    try:
        return key > cursor
    except TypeError:
        raise InvalidCursorError from None


def count_tags(cards: Sequence[PublishedCard]) -> tuple[TagCount, ...]:
    """Hashtags by frequency, then alphabetically."""
    counts: dict[str, int] = {}
    for card in cards:
        for tag in dict.fromkeys(card.tags):
            counts[tag] = counts.get(tag, 0) + 1
    return tuple(
        TagCount(tag, count)
        for tag, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    )


def count_years(values: Iterable[int]) -> tuple[YearCount, ...]:
    """Decades or years, newest first, with their counts."""
    counts: dict[int, int] = {}
    for value in values:
        counts[value] = counts.get(value, 0) + 1
    return tuple(YearCount(value, count) for value, count in sorted(counts.items(), reverse=True))


def build_page(cards: Sequence[PublishedCard], query: ReaderQuery) -> ReaderPage:
    """Filter, facet, order, and page published cards."""
    base = [card for card in cards if matches_words(card, query.q) and has_tags(card, query.tags)]
    in_decade = [card for card in base if in_years(card, query.decade, None)]
    selected = [card for card in in_decade if in_years(card, None, query.year)]

    ordered = sorted(selected, key=lambda card: sort_key(card, query.sort))
    if query.cursor is not None:
        cursor = decode_cursor(query.cursor)
        ordered = [card for card in ordered if after(sort_key(card, query.sort), cursor)]
    limit = min(max(query.limit, 1), MAX_PAGE_SIZE)
    items = ordered[:limit]
    more = len(ordered) > limit
    return ReaderPage(
        items=tuple(items),
        total=len(selected),
        next_cursor=encode_cursor(sort_key(items[-1], query.sort)) if more else None,
        tags=count_tags(selected),
        decades=count_years(decade_of(card.year) for card in base if card.year is not None),
        years=count_years(card.year for card in in_decade if card.year is not None),
    )


def related_groups(
    card: PublishedCard, others: Sequence[PublishedCard], *, shared_tags_min: int
) -> tuple[RelatedGroup, ...]:
    """Reviews of the same artist, the same label, or sharing enough hashtags; no empty groups."""
    candidates = sorted(
        (item for item in others if item.id != card.id),
        key=lambda item: (
            item.published_at is not None,
            item.published_at or datetime.min.replace(tzinfo=UTC),
        ),
        reverse=True,
    )
    shown: set[str] = set()
    own_tags = {tag.casefold() for tag in card.tags}
    label = (card.label or "").casefold()

    def shared(item: PublishedCard) -> int:
        return len(own_tags & {tag.casefold() for tag in item.tags})

    rules: tuple[tuple[RelatedKind, Callable[[PublishedCard], bool]], ...] = (
        ("artist", lambda item: item.artist.casefold() == card.artist.casefold()),
        ("label", lambda item: bool(label) and (item.label or "").casefold() == label),
        ("tags", lambda item: shared(item) >= shared_tags_min),
    )
    groups: list[RelatedGroup] = []
    for kind, rule in rules:
        found = [item for item in candidates if item.id not in shown and rule(item)]
        if kind == "tags":
            found.sort(key=shared, reverse=True)
        found = found[:RELATED_LIMIT]
        shown.update(item.id for item in found)
        if found:
            groups.append(RelatedGroup(kind, tuple(found)))
    return tuple(groups)


@final
class ReaderService:
    """Public, read-only use cases over published reviews."""

    def __init__(
        self,
        *,
        reviews: PublishedReviews,
        covers: CoverStore,
        albums: AlbumService,
        shared_tags_min: int,
    ) -> None:
        self._reviews = reviews
        self._covers = covers
        self._albums = albums
        self._shared_tags_min = shared_tags_min

    async def list_reviews(self, query: ReaderQuery) -> ReaderPage:
        """List published reviews with filters, facets, and a cursor."""
        return build_page([card_of(source) for source in await self._reviews.card_sources()], query)

    async def get(self, slug: str) -> PublishedReview:
        """Return a visible review by slug, with every archive source text."""
        entry = await self._require(slug)
        posts: list[PublishedPost] = []
        for post in entry.review.archive.posts if entry.review.archive is not None else ():
            post_text, post_entities = render_body(parse_body(post.body))
            posts.append(
                PublishedPost(
                    vk_id=post.vk_id,
                    url=post.url,
                    published_at=post.published_at,
                    signature=post.signature,
                    text=post_text,
                    entities=post_entities,
                )
            )
        if posts:
            text, entities = posts[0].text, posts[0].entities
        else:
            text, entities = render_body(parse_body(entry.review.body))
        return PublishedReview(
            card=card_of(card_source(entry)),
            text=text,
            entities=entities,
            links=public_links(entry.review),
            albums=album_refs(entry.review),
            posts=tuple(posts),
            parts=entry.review.archive.parts if entry.review.archive is not None else (),
        )

    async def find(self, slug: str) -> PublishedReview | None:
        """Return a published review by slug, or None."""
        try:
            return await self.get(slug)
        except PublishedReviewNotFoundError:
            return None

    async def slug_for_id(self, review_id: str) -> str:
        """Return the slug of a published review by its ID, for old links."""
        slug = await self._reviews.slug_of(review_id)
        if slug is None:
            raise PublishedReviewNotFoundError(review_id)
        return slug

    async def related(self, slug: str) -> tuple[RelatedGroup, ...]:
        """Return the related groups of a published review."""
        cards = [card_of(source) for source in await self._reviews.card_sources()]
        card = next((item for item in cards if item.slug == slug), None)
        if card is None:
            raise PublishedReviewNotFoundError(slug)
        return related_groups(card, cards, shared_tags_min=self._shared_tags_min)

    async def dossier(self, slug: str) -> StoredDossier:
        """Return the dossier of a published review."""
        await self._require(slug)
        dossier = await self._reviews.dossier(slug)
        if dossier is None:
            raise NotFoundError(f"Review {slug} has no reference data")
        return dossier

    async def part_references(self, slug: str) -> tuple[ArchiveRelease, ...]:
        """Return the catalog parts of a visible multi-release review."""
        entry = await self._require(slug)
        archive = entry.review.archive
        if archive is None or not entry.review.is_multi_release:
            raise NotFoundError(f"Review {slug} has no release parts")
        return archive.parts

    async def cover_file(self, cover_id: str, *, thumbnail: bool = False) -> Path:
        """Return the image or thumbnail of a cover selected by a published review."""
        cover = await self._reviews.cover(cover_id)
        path = None if cover is None else cover.thumbnail_path if thumbnail else cover.path
        if path is None:
            raise NotFoundError(f"Cover {cover_id} was not found")
        return self._covers.locate(path)

    async def album_tracks(self, slug: str, service: AlbumSource) -> AlbumTracks:
        """List the tracks of the review's album on a service."""
        return await self._albums.tracks(await self._album_url(slug, service))

    async def stream_url(self, slug: str, service: AlbumSource, track_id: str) -> str:
        """Return a short-lived audio URL of a track of the review's album."""
        return await self._albums.stream_url(await self._album_url(slug, service), track_id)

    async def _album_url(self, slug: str, service: AlbumSource) -> str:
        entry = await self._require(slug)
        for ref in album_refs(entry.review):
            if ref.service == service:
                return ref.url
        raise NotFoundError(f"Review {slug} has no {service} album")

    async def _require(self, slug: str) -> PublishedEntry:
        entry = await self._reviews.find(slug)
        if entry is None:
            raise PublishedReviewNotFoundError(slug)
        return entry
