import asyncio
import copy
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import TracebackType
from typing import Final, Self

from app.services.covers import Cover, InvalidImageError, StoredImage
from app.services.lookup import LinkCandidate, LookupResult, StoredDossier, TagCandidate
from app.services.reviews import LookupStatus, Review, ReviewStatus, ReviewSummary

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

    async def lookup(self, artist: str, album: str) -> LookupResult:
        self.calls.append((artist, album))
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
class FakeCoverStore:
    """A `CoverStore` that accepts bytes starting with `IMG` and records file operations."""

    root: Path = Path("/covers")
    files: set[str] = field(default_factory=set)

    async def save(self, review_id: str, cover_id: str, data: bytes) -> StoredImage:
        if not data.startswith(b"IMG"):
            raise InvalidImageError("The file is not a readable image")
        path, thumbnail = f"{review_id}/{cover_id}.jpg", f"{review_id}/{cover_id}_thumb.jpg"
        self.files |= {path, thumbnail}
        return StoredImage(path=path, thumbnail_path=thumbnail, width=1200, height=1000)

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


class MemoryReviews:
    def __init__(self, tables: Tables) -> None:
        self.tables = tables

    async def add(self, review: Review) -> None:
        self.tables.reviews[review.id] = review

    async def get(self, review_id: str) -> Review | None:
        return self.tables.reviews.get(review_id)

    async def save(self, review: Review) -> None:
        if review.id not in self.tables.reviews:
            raise LookupError(review.id)
        self.tables.reviews[review.id] = review

    async def delete(self, review_id: str) -> bool:
        if self.tables.reviews.pop(review_id, None) is None:
            return False
        self.tables.dossiers.pop(review_id, None)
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
            )
            for r in reviews
            if status is None or r.status == status
        ]

    async def ids_with_lookup_status(self, status: LookupStatus) -> list[str]:
        return [r.id for r in self.tables.reviews.values() if r.lookup_status == status]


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

    async def __aenter__(self) -> Self:
        self.staged = copy.copy(self.database.tables)
        self.staged.reviews = dict(self.database.tables.reviews)
        self.staged.dossiers = dict(self.database.tables.dossiers)
        self.staged.covers = dict(self.database.tables.covers)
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
