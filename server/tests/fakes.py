import asyncio
import copy
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import TracebackType
from typing import Final, Self

from app.services.albums import CachedTracks, Track
from app.services.covers import Cover, CoverDownloadError, InvalidImageError, StoredImage
from app.services.lookup import LinkCandidate, LookupResult, StoredDossier, TagCandidate
from app.services.publications import Channel, Publication
from app.services.render import Entity
from app.services.reviews import LookupStatus, Review, ReviewStatus, ReviewSummary
from app.services.slugs import belongs_to
from app.services.telegram import ChatAccess

START: Final[datetime] = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)


def lookup_result(**overrides: object) -> LookupResult:
    values: dict[str, object] = {
        "artist": "Daniel Crommie",
        "title": "Animosity",
        "date": "2019-03-01",
        "labels": ("Mental Experience",),
        "tags": (
            TagCandidate("Dungeon Synth", "genre", 0.9, 2),
            TagCandidate("Electronic", "genre", 0.5, 3),
            TagCandidate("Ambient", "style", 0.5, 1),
            TagCandidate("dark", "mood", 1.0, 4),
        ),
        "links": (
            LinkCandidate(
                "apple_music", "https://music.apple.com/us/album/animosity/1", "album", 1
            ),
            LinkCandidate("spotify", "https://open.spotify.com/artist/x", "artist", 1),
            LinkCandidate("bandcamp", "https://crommie.bandcamp.com/album/animosity", "album", 2),
        ),
        "dossier_json": {"identity": {"title": "Animosity"}},
        "deadwax_version": "0.3.0",
    }
    values.update(overrides)
    return LookupResult(**values)  # type: ignore[arg-type]


@dataclass
class FakeLookup:
    """A `ReferenceLookup` returning a canned result, failing, or waiting for a gate."""

    result: LookupResult = field(default_factory=lookup_result)
    error: Exception | None = None
    gate: asyncio.Event | None = None
    calls: list[tuple[str, str]] = field(default_factory=list)
    hints: list[tuple[int | None, str | None]] = field(default_factory=list)

    async def lookup(
        self,
        artist: str,
        album: str,
        *,
        year: int | None = None,
        label: str | None = None,
    ) -> LookupResult:
        self.calls.append((artist, album))
        self.hints.append((year, label))
        if self.gate is not None:
            await self.gate.wait()
        if self.error is not None:
            raise self.error
        return self.result


@dataclass
class FakeJobQueue:
    submitted: list[str] = field(default_factory=list)

    def submit(self, review_id: str) -> None:
        self.submitted.append(review_id)


@dataclass
class FakeClock:
    current: datetime = START

    def now(self) -> datetime:
        return self.current

    def advance(self, seconds: float = 60) -> None:
        self.current += timedelta(seconds=seconds)


@dataclass
class FakeCoverDownloader:
    """A `CoverDownloader` answering from canned bytes or errors per URL."""

    responses: dict[str, bytes | Exception] = field(default_factory=dict)
    calls: list[str] = field(default_factory=list)

    async def fetch(self, url: str) -> bytes:
        self.calls.append(url)
        response = self.responses.get(url, CoverDownloadError("not found"))
        if isinstance(response, Exception):
            raise response
        return response


@dataclass
class FakeCoverStore:
    """A `CoverStore` that accepts bytes starting with `IMG` and records file operations."""

    root: Path = Path("/covers")
    files: set[str] = field(default_factory=set)

    async def save(self, review_id: str, cover_id: str, data: bytes) -> StoredImage:
        if not data.startswith(b"IMG"):
            raise InvalidImageError("The file is not a readable image")
        path, thumbnail = f"{review_id}/{cover_id}.jpg", f"{review_id}/{cover_id}_thumb.jpg"
        self.files |= {path, thumbnail}
        width, height = 1200, 1000
        if data.startswith(b"IMG:"):
            width, height = (int(side) for side in data[4:].decode().split("x"))
        return StoredImage(
            path=path,
            thumbnail_path=thumbnail,
            width=width,
            height=height,
            source_format="PNG",
        )

    async def delete(self, review_id: str, cover_id: str) -> None:
        self.files -= {f"{review_id}/{cover_id}.jpg", f"{review_id}/{cover_id}_thumb.jpg"}

    async def delete_review(self, review_id: str) -> None:
        self.files = {name for name in self.files if not name.startswith(f"{review_id}/")}

    def locate(self, relative_path: str) -> Path:
        return self.root / relative_path


@dataclass
class Tables:
    reviews: dict[str, Review] = field(default_factory=dict)
    dossiers: dict[str, StoredDossier] = field(default_factory=dict)
    covers: dict[str, Cover] = field(default_factory=dict)
    channels: dict[str, Channel] = field(default_factory=dict)
    publications: dict[str, Publication] = field(default_factory=dict)


class MemoryReviews:
    def __init__(self, tables: Tables) -> None:
        self.tables = tables

    async def add(self, review: Review) -> None:
        self.tables.reviews[review.id] = review

    async def get(self, review_id: str) -> Review | None:
        review = self.tables.reviews.get(review_id)
        if review is None:
            return None
        return replace(review, publication=current_publication(self.tables, review_id))

    async def save(self, review: Review) -> None:
        if review.id not in self.tables.reviews:
            raise LookupError(review.id)
        self.tables.reviews[review.id] = replace(review, publication=None)

    async def delete(self, review_id: str) -> bool:
        if self.tables.reviews.pop(review_id, None) is None:
            return False
        self.tables.dossiers.pop(review_id, None)
        self.tables.publications = {
            key: item
            for key, item in self.tables.publications.items()
            if item.review_id != review_id
        }
        self.tables.covers = {
            key: cover for key, cover in self.tables.covers.items() if cover.review_id != review_id
        }
        return True

    async def summaries(self, status: ReviewStatus | None = None) -> list[ReviewSummary]:
        reviews = sorted(self.tables.reviews.values(), key=lambda r: r.updated_at, reverse=True)
        return [
            ReviewSummary(
                id=r.id,
                artist=r.tech.artist or r.artist_query,
                album=r.tech.title or r.album_query,
                status=r.status,
                lookup_status=r.lookup_status,
                updated_at=r.updated_at,
                cover_id=r.cover_id,
                year=r.tech.year,
                label=r.tech.label,
            )
            for r in reviews
            if status is None or r.status == status
        ]

    async def ids_with_lookup_status(self, status: LookupStatus) -> list[str]:
        return [r.id for r in self.tables.reviews.values() if r.lookup_status == status]

    async def taken_slugs(self, base: str) -> set[str]:
        return {r.slug for r in self.tables.reviews.values() if belongs_to(r.slug, base)}


class MemoryDossiers:
    def __init__(self, tables: Tables) -> None:
        self.tables = tables

    async def get(self, review_id: str) -> StoredDossier | None:
        return self.tables.dossiers.get(review_id)

    async def put(self, review_id: str, dossier: StoredDossier) -> None:
        self.tables.dossiers[review_id] = dossier


class MemoryCovers:
    def __init__(self, tables: Tables) -> None:
        self.tables = tables

    async def add(self, cover: Cover) -> None:
        self.tables.covers[cover.id] = cover

    async def get(self, cover_id: str) -> Cover | None:
        return self.tables.covers.get(cover_id)

    async def for_review(self, review_id: str) -> list[Cover]:
        covers = [cover for cover in self.tables.covers.values() if cover.review_id == review_id]
        return sorted(covers, key=lambda cover: cover.position)


def with_channel(tables: Tables, publication: Publication) -> Publication:
    channel = tables.channels.get(publication.channel_id or "")
    return replace(
        publication,
        channel_id=channel.id if channel else None,
        channel_title=channel.title if channel else None,
        chat_id=channel.chat_id if channel else None,
    )


def current_publication(tables: Tables, review_id: str) -> Publication | None:
    items = [
        item
        for item in tables.publications.values()
        if item.review_id == review_id and item.kind == "channel"
    ]
    if not items:
        return None
    return with_channel(tables, max(items, key=lambda item: item.created_at))


class MemoryChannels:
    def __init__(self, tables: Tables) -> None:
        self.tables = tables

    async def list_all(self) -> list[Channel]:
        return sorted(self.tables.channels.values(), key=lambda c: (c.position, c.created_at))

    async def get(self, channel_id: str) -> Channel | None:
        return self.tables.channels.get(channel_id)

    async def add(self, channel: Channel) -> None:
        self.tables.channels[channel.id] = channel

    async def save(self, channel: Channel) -> None:
        if channel.id not in self.tables.channels:
            raise LookupError(channel.id)
        self.tables.channels[channel.id] = channel

    async def delete(self, channel_id: str) -> bool:
        return self.tables.channels.pop(channel_id, None) is not None


class MemoryPublications:
    def __init__(self, tables: Tables) -> None:
        self.tables = tables

    async def add(self, publication: Publication) -> None:
        self.tables.publications[publication.id] = publication

    async def save(self, publication: Publication) -> None:
        if publication.id not in self.tables.publications:
            raise LookupError(publication.id)
        self.tables.publications[publication.id] = publication

    async def delete(self, publication_id: str) -> None:
        self.tables.publications.pop(publication_id, None)

    async def current(self, review_id: str) -> Publication | None:
        return current_publication(self.tables, review_id)

    def _pending(self) -> list[Publication]:
        return [
            with_channel(self.tables, item)
            for item in self.tables.publications.values()
            if item.kind == "channel"
            and item.published_at is None
            and item.error is None
            and self.tables.reviews[item.review_id].status == "scheduled"
        ]

    async def due(self, now: datetime) -> list[Publication]:
        items = [
            item
            for item in self._pending()
            if item.claimed_at is None and item.scheduled_at and item.scheduled_at <= now
        ]
        return sorted(items, key=lambda item: item.scheduled_at or now)

    async def claim(self, publication_id: str, now: datetime) -> bool:
        item = self.tables.publications[publication_id]
        if item.claimed_at is not None or item.published_at is not None:
            return False
        self.tables.publications[publication_id] = replace(item, claimed_at=now)
        return True

    async def interrupted(self) -> list[Publication]:
        return [item for item in self._pending() if item.claimed_at is not None]


@dataclass
class MemoryDatabase:
    """Committed tables shared by every unit of work."""

    tables: Tables = field(default_factory=Tables)
    commits: int = 0

    def unit_of_work(self) -> MemoryUnitOfWork:
        return MemoryUnitOfWork(self)


class MemoryUnitOfWork:
    """A `ReviewUnitOfWork` working on a copy of the tables until commit."""

    def __init__(self, database: MemoryDatabase) -> None:
        self.database = database
        self.staged = Tables()

    @property
    def reviews(self) -> MemoryReviews:
        return MemoryReviews(self.staged)

    @property
    def dossiers(self) -> MemoryDossiers:
        return MemoryDossiers(self.staged)

    @property
    def covers(self) -> MemoryCovers:
        return MemoryCovers(self.staged)

    @property
    def channels(self) -> MemoryChannels:
        return MemoryChannels(self.staged)

    @property
    def publications(self) -> MemoryPublications:
        return MemoryPublications(self.staged)

    async def __aenter__(self) -> Self:
        self.staged = copy.copy(self.database.tables)
        self.staged.reviews = dict(self.database.tables.reviews)
        self.staged.dossiers = dict(self.database.tables.dossiers)
        self.staged.covers = dict(self.database.tables.covers)
        self.staged.channels = dict(self.database.tables.channels)
        self.staged.publications = dict(self.database.tables.publications)
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        return None

    async def commit(self) -> None:
        self.database.tables = self.staged
        self.database.commits += 1
        await self.__aenter__()

    async def rollback(self) -> None:
        await self.__aenter__()


@dataclass
class FakeTelegramGateway:
    """A `TelegramGateway` recording calls; `error` is raised by the next call."""

    calls: list[tuple[str, dict[str, object]]] = field(default_factory=list)
    error: Exception | None = None
    access: ChatAccess = field(
        default_factory=lambda: ChatAccess(
            title="Uye",
            username="uye",
            type="channel",
            status="administrator",
            can_post=True,
        ),
    )
    next_message_id: int = 100

    def _record(self, name: str, **arguments: object) -> int:
        self.calls.append((name, arguments))
        if self.error is not None:
            error, self.error = self.error, None
            raise error
        self.next_message_id += 1
        return self.next_message_id

    async def send_photo(
        self,
        chat_id: str,
        photo: Path,
        caption: str,
        entities: Sequence[Entity],
        *,
        silent: bool,
    ) -> int:
        return self._record(
            "send_photo",
            chat_id=chat_id,
            photo=photo,
            text=caption,
            entities=entities,
            silent=silent,
        )

    async def send_text(
        self,
        chat_id: str,
        text: str,
        entities: Sequence[Entity],
        *,
        preview_url: str | None,
        silent: bool,
    ) -> int:
        return self._record(
            "send_text",
            chat_id=chat_id,
            text=text,
            entities=entities,
            preview_url=preview_url,
            silent=silent,
        )

    async def edit_caption(
        self,
        chat_id: str,
        message_id: int,
        caption: str,
        entities: Sequence[Entity],
    ) -> None:
        self._record("edit_caption", chat_id=chat_id, message_id=message_id, text=caption)

    async def edit_photo(
        self,
        chat_id: str,
        message_id: int,
        photo: Path,
        caption: str,
        entities: Sequence[Entity],
    ) -> None:
        self._record(
            "edit_photo",
            chat_id=chat_id,
            message_id=message_id,
            photo=photo,
            text=caption,
        )

    async def edit_text(
        self,
        chat_id: str,
        message_id: int,
        text: str,
        entities: Sequence[Entity],
        *,
        preview_url: str | None,
    ) -> None:
        self._record(
            "edit_text",
            chat_id=chat_id,
            message_id=message_id,
            text=text,
            preview_url=preview_url,
        )

    async def check_chat(self, chat_id: str) -> ChatAccess:
        self._record("check_chat", chat_id=chat_id)
        return self.access

    @property
    def names(self) -> list[str]:
        return [name for name, _ in self.calls]


@dataclass
class FakeSpotifyAlbums:
    """Spotify albums answered from memory."""

    found: tuple[Track, ...] = (
        Track("t1", 1, "One", 61.5, playable=True, uri="spotify:track:t1", artist="Vessel"),
        Track("t2", 2, "Two", 30.0, playable=False, uri="spotify:track:t2"),
    )
    error: Exception | None = None
    calls: list[str] = field(default_factory=list)
    gate: asyncio.Event | None = None

    async def tracks(self, album_id: str) -> tuple[Track, ...]:
        self.calls.append(album_id)
        if self.gate is not None:
            await self.gate.wait()
        if self.error is not None:
            raise self.error
        return self.found


@dataclass
class FakeBandcampAlbums:
    """Bandcamp albums answered from memory."""

    found: tuple[Track, ...] = (Track("11", 1, "Key", 65.0, playable=True),)
    error: Exception | None = None
    calls: list[str] = field(default_factory=list)
    refreshes: list[bool] = field(default_factory=list)
    gate: asyncio.Event | None = None
    started: asyncio.Event = field(default_factory=asyncio.Event)

    async def tracks(self, url: str) -> tuple[Track, ...]:
        self.calls.append(url)
        self.started.set()
        if self.gate is not None:
            await self.gate.wait()
        if self.error is not None:
            raise self.error
        return self.found

    async def stream_url(self, url: str, track_id: str, *, refresh: bool = False) -> str:
        self.calls.append(url)
        self.refreshes.append(refresh)
        if self.error is not None:
            raise self.error
        return f"https://t4.bcbits.com/stream/{track_id}"


@dataclass
class MemoryAlbumCache:
    """Stored track lists kept in a dict."""

    entries: dict[str, CachedTracks] = field(default_factory=dict)
    error: Exception | None = None

    async def get(self, url: str) -> CachedTracks | None:
        if self.error is not None:
            raise self.error
        return self.entries.get(url)

    async def put(self, url: str, entry: CachedTracks) -> None:
        if self.error is not None:
            raise self.error
        self.entries[url] = entry

    async def delete(self, url: str) -> None:
        if self.error is not None:
            raise self.error
        self.entries.pop(url, None)
