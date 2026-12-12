from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol, final


@final
@dataclass(frozen=True, slots=True)
class TagCandidate:
    """A tag found by the reference lookup, with its vocabulary and support."""

    name: str
    kind: str
    weight: float | None
    source_count: int


@final
@dataclass(frozen=True, slots=True)
class LinkCandidate:
    """A service page of the record found by the reference lookup."""

    service: str
    url: str
    target: str
    source_count: int


@final
@dataclass(frozen=True, slots=True)
class CoverCandidate:
    """A cover image the reference lookup offers for download."""

    url: str
    width: int | None
    height: int | None
    source: str
    thumbnail_url: str | None = None


@final
@dataclass(frozen=True, slots=True)
class LookupResult:
    """The reference facts needed by the tech part, plus the opaque dossier."""

    artist: str | None
    title: str | None

    # ISO date, possibly partial (`1994`, `1994-05`).
    date: str | None

    labels: tuple[str, ...]
    tags: tuple[TagCandidate, ...]
    links: tuple[LinkCandidate, ...]
    dossier_json: dict[str, object]
    deadwax_version: str
    cover_candidates: tuple[CoverCandidate, ...] = ()


@final
@dataclass(frozen=True, slots=True)
class TagSuggestion:
    """A ranked genre tag offered to the author as a hashtag."""

    name: str
    hashtag: str
    kind: str
    weight: float | None
    source_count: int


@final
@dataclass(frozen=True, slots=True)
class StoredDossier:
    """The dossier saved for a review with the tag suggestions derived from it."""

    payload: dict[str, object]
    deadwax_version: str
    generated_at: datetime
    tag_suggestions: tuple[TagSuggestion, ...] = field(default=())


class ReferenceLookup(Protocol):
    """Collect reference facts about an album."""

    async def lookup(
        self,
        artist: str,
        album: str,
        *,
        year: int | None = None,
        label: str | None = None,
    ) -> LookupResult:
        """Look the album up in the reference sources."""
        ...


class DossierRepository(Protocol):
    """Store the dossier of each review within a unit of work."""

    async def get(self, review_id: str) -> StoredDossier | None:
        """Find the dossier of a review."""
        ...

    async def put(self, review_id: str, dossier: StoredDossier) -> None:
        """Insert or replace the dossier of a review."""
        ...
