"""Import the verified UYEBAR archive ledger into Postgres.

Usage:
    uv run python -m app.tools.import_vk_archive \
        --posts data/posts.json --playlists data/playlists.json \
        --ledger var/uyebar-archive/ledger.json --cache var/uyebar-archive/lookup-cache.json

``--dry-run`` is the default and only reads the database. ``--enrich`` performs one uyedig
lookup per release part and caches the request, result, version, and cover candidate.
``--apply`` writes the cards from the ledger and cache in one transaction per release;
with ``--update-existing`` it also rewrites already imported releases from the cache.
``--remove-release-key`` instead deletes archive cards that are no longer in the ledger.
"""

import argparse
import asyncio
import csv
import fcntl
import hashlib
import json
import re
import sys
import uuid
from collections import defaultdict
from collections.abc import Callable, Collection, Iterator, Mapping, Sequence
from contextlib import contextmanager, nullcontext
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from importlib.metadata import version
from pathlib import Path
from typing import Final, Literal, NotRequired, Protocol, TypedDict, final
from urllib.parse import urlsplit, urlunsplit

import httpx
from PIL import ImageOps
from sqlalchemy import Engine, create_engine, delete, select, text
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool
from uyedig import (
    AdapterCheckpoint,
    InvalidQueryError,
    VersionKind,
    parse_title,
    same_numbered_album_title,
)
from uyedig.core.normalize import fold

from app.config import Settings, load_settings
from app.infra.cover_downloader import USER_AGENT, HttpCoverDownloader
from app.infra.covers import FileCoverStore, normalize, open_image
from app.infra.db import MIGRATION_DRIVER, with_driver
from app.infra.models import (
    ArchiveCard,
    ArchiveCardPost,
    ArchiveReleasePart,
    Cover,
    Dossier,
    Review,
    VkPost,
)
from app.infra.repositories import suggestion_to_json, tech_to_json
from app.infra.uyedig import (
    ALBUM_LOOKUP_SOURCES,
    AlbumLookupRequest,
    album_source_states,
    open_uyedig_lookup,
)
from app.services.body import parse_body
from app.services.covers import CoverDownloader, CoverDownloadError, InvalidImageError
from app.services.errors import InvalidInputError
from app.services.lookup import CoverCandidate, LinkCandidate, LookupResult, TagCandidate
from app.services.slugs import TRANSLITERATION, slug_base, unique_slug
from app.services.techpart import (
    MAX_URL,
    ExtraLink,
    LinkSlot,
    TechPart,
    derive_tech,
    initial_tech,
    normalize_hashtag,
    normalize_tech,
    rank_tags,
)

FORMAT: Final[str] = "uyebar-archive-ledger/1"
CACHE_VERSION: Final[int] = 5
LEGACY_LOOKUP_VERSIONS: Final[frozenset[str]] = frozenset(
    {"0.8.0", "0.9.0", "0.9.1", "0.9.2", "0.9.3", "0.10.0"}
)
IMPORT_LOCK: Final[int] = 728_913_461
MAX_ATTEMPTS: Final[int] = 3
MAX_PARTS: Final[int] = 8
QUERY_FIELDS: Final[tuple[str, ...]] = (
    "artist_query",
    "title_query",
    "year_query",
    "label_query",
    "url_query",
    "catalog_number_query",
)
RELEASE_URL_PATHS: Final[Mapping[str, str]] = {
    "discogs.com": r"/(?:[a-z]{2}/)?(?:release|master)/[0-9]+(?:-[^/]+)?/?",
    "beatport.com": r"/release/[^/]+/[0-9]+/?",
    "open.spotify.com": r"/(?:intl-[a-z]+/)?album/[a-zA-Z0-9]+/?",
    "music.apple.com": r"/(?:[a-z]{2}/)?album/(?:[^/]+/)?[0-9]+/?",
    "bandcamp.com": r"/album/[^/]+/?",
}
FORMAT_SUFFIX: Final[re.Pattern[str]] = re.compile(
    r"(?:\s+|[-\u2013\u2014]\s*)(?:e\.?p\.?|single|mixtape)$", re.IGNORECASE
)
WITH_REMIXES: Final[re.Pattern[str]] = re.compile(r"(?:[&+]|\band\b)\s*remixes\b", re.IGNORECASE)
SELF_TITLED: Final[re.Pattern[str]] = re.compile(r"s/t(?:\s+ep)?", re.IGNORECASE)
SELF_TITLED_MARKER: Final[re.Pattern[str]] = re.compile(
    r"(?<=\S)(?:\s*[-\u2013\u2014:]\s*|\s+)(?:s/t|\(s/t\))$", re.IGNORECASE
)
ARTIST_SEPARATOR: Final[re.Pattern[str]] = re.compile(r"\s+[-\u2013\u2014]\s+|\s*:\s+")
CYRILLIC: Final[re.Pattern[str]] = re.compile(r"[\u0400-\u04ff]")
TITLE_AMPERSAND: Final[re.Pattern[str]] = re.compile(r"\s+&\s+")
CATALOG_TITLE: Final[re.Pattern[str]] = re.compile(r"^([a-z]{2,}) ?(0\d+)$")
REMIX_WORDS: Final[frozenset[str]] = frozenset({"remix", "mix", "version", "edit"})
LOOKUP_CONCURRENCY: Final[int] = 2
NORMAL_SOURCE_OUTCOMES: Final[frozenset[str]] = frozenset({"not_found", "no_match"})
RETRY_BASE: Final[float] = 2.0
RETRY_MAX: Final[float] = 60.0
RETRY_AFTER: Final[re.Pattern[str]] = re.compile(r"retry[- ]after[:\s]+(\d+)", re.IGNORECASE)
RATE_LIMIT_WAIT: Final[re.Pattern[str]] = re.compile(r"asked to wait (\d+) s", re.IGNORECASE)
CONNECTOR_WORDS: Final[frozenset[str]] = frozenset({"and", "feat", "ft", "vs", "versus", "with"})
LABEL_SUFFIX_WORDS: Final[frozenset[str]] = frozenset(
    {
        "co",
        "corp",
        "inc",
        "limited",
        "ltd",
        "music",
        "rec",
        "record",
        "records",
        "recording",
        "recordings",
    }
)
LABEL_STOP_WORDS: Final[frozenset[str]] = frozenset({"at", "for", "in", "of", "on", "the"})
MIN_NAME_WORDS: Final[int] = 2

# "This release has no known cover art" images that Album of the Year serves as covers. Its CDN
# encodes them anew, so their checksums change.
PLACEHOLDER_COVERS: Final[frozenset[str]] = frozenset(
    {
        "https://cdn.albumoftheyear.org/album/70165-guccistreams-2_122438.jpg",
        "https://cdn.albumoftheyear.org/album/70270-chalice_164816.jpg",
    }
)
EMPTY_DOC: Final[dict[str, object]] = {"type": "doc", "content": []}

type MatchStatus = Literal["matched", "no_match"]
type QueueItem = tuple[str, str, str]


class ImportFailureError(Exception):
    """The ledger, cache, or target database cannot be imported as requested."""


@dataclass(frozen=True, slots=True)
class Paths:
    """Explicit input and local cache paths of one import run."""

    posts: Path
    playlists: Path
    ledger: Path
    cache: Path
    covers: Path
    report: Path


@dataclass(frozen=True, slots=True)
class SourcePost:
    """A VK post of a release, with its text body."""

    vk_id: str
    url: str
    published_at: datetime | None
    signature: str | None
    body: dict[str, object] | None


@dataclass(frozen=True, slots=True)
@final
class CoverOverride:
    """A curator's confirmed image and the page that identifies it."""

    url: str
    source_url: str


@dataclass(frozen=True, slots=True)
class Part:
    """The curated identity and optional query overrides for one release."""

    artist: str
    title: str
    year: int | None
    label: str | None
    artist_query: str | None = field(default=None, kw_only=True)
    title_query: str | None = field(default=None, kw_only=True)
    year_query: int | None = field(default=None, kw_only=True)
    label_query: str | None = field(default=None, kw_only=True)
    url_query: str | None = field(default=None, kw_only=True)
    catalog_number_query: str | None = field(default=None, kw_only=True)
    cover_override: CoverOverride | None = field(default=None, kw_only=True)

    # Curated reason that no supported catalogue has the release.
    no_identity: str | None = field(default=None, kw_only=True)

    @property
    def has_query_override(self) -> bool:
        """Check whether the ledger supplies any query field."""
        return any(
            value is not None
            for value in (
                self.artist_query,
                self.title_query,
                self.year_query,
                self.label_query,
                self.url_query,
                self.catalog_number_query,
            )
        )


@dataclass(frozen=True, slots=True)
class LookupPart(Part):
    """A catalog identity with its cache key and verified listening links."""

    key: str
    listening_urls: frozenset[str]


@dataclass(frozen=True, slots=True)
class PlannedCard:
    """One release from the ledger, ready for a lookup or an import."""

    release_key: str
    artist: str
    title: str
    year: int | None
    label: str | None
    tags: tuple[str, ...]
    links: tuple[dict[str, str], ...]
    texts: tuple[SourcePost, ...]
    published_at: datetime | None
    date_source: str
    date_reason: str | None
    source_playlists: tuple[dict[str, object], ...]
    primary_post_id: str | None
    parts: tuple[Part, ...]

    @property
    def body(self) -> dict[str, object] | None:
        """The first source text, or None for a card without text."""
        return next((post.body for post in self.texts if post.body), None)

    @property
    def lookup_parts(self) -> tuple[LookupPart, ...]:
        """Address the lookups in ledger order, keeping the legacy singleton key."""
        single = len(self.parts) == 1
        # A listening link attached to a bundle cannot identify a particular member.
        urls = frozenset(link["url"] for link in self.links if link.get("type") == "listen")
        return tuple(
            LookupPart(
                part.artist,
                part.title,
                part.year,
                part.label,
                key=self.release_key if single else f"{self.release_key}#p{index}",
                listening_urls=urls if single else frozenset(),
                artist_query=part.artist_query,
                title_query=part.title_query,
                year_query=part.year_query,
                label_query=part.label_query,
                url_query=part.url_query,
                catalog_number_query=part.catalog_number_query,
                cover_override=part.cover_override,
                no_identity=part.no_identity,
            )
            for index, part in enumerate(self.parts, start=1)
        )


@dataclass(frozen=True, slots=True)
class CoverChoice:
    """The winning cover candidate and its real dimensions before normalization."""

    url: str
    source: str
    width: int
    height: int
    data: bytes = field(repr=False)


@dataclass(frozen=True, slots=True)
class DryRunChecks:
    """Expected target changes and conflicts of a dry run."""

    existing: list[str]
    new: list[PlannedCard]
    slug_suffixes: int
    post_conflicts: list[str]
    missing_cache: list[str]
    stale_cache: list[str]
    invalid_covers: list[str]
    incomplete_sources: list[str]


class SourceFailure(TypedDict):
    """One reported failure and the public location of its response."""

    kind: str
    url: NotRequired[str]


class CoverFailure(TypedDict):
    """One failed cover candidate with its public URL and diagnostic."""

    url: str
    source: str
    reason: str


class SourceOutcome(TypedDict):
    """Observed outcome of one source on the latest lookup attempt."""

    status: Literal["ok", "absent", "failed"]
    reason: str | None
    retry_at: NotRequired[str]
    failures: NotRequired[list[SourceFailure]]


@dataclass(frozen=True, slots=True)
@final
class SourceDiagnostic:
    """Source failure details extracted from a serialized dossier."""

    kind: str
    reason: str
    retry_at: datetime | None
    url: str | None


class ArchiveLookup(Protocol):
    """An archive lookup with evidence of which adapters ran."""

    async def lookup_archive(
        self,
        query: AlbumLookupRequest,
        *,
        resume: Collection[AdapterCheckpoint],
        on_checkpoint: Callable[[AdapterCheckpoint], None],
    ) -> tuple[LookupResult, frozenset[str]]:
        """Return the merged result and the adapters that finished."""
        ...


@dataclass
class CacheEntry:
    """One pinned uyedig outcome of a release."""

    status: MatchStatus | Literal["failed", "cover_pending"]
    request: Mapping[str, object]
    result: dict[str, object] | None = None
    reason: str | None = None
    attempts: int = 1
    updated_at: str = ""
    cover: dict[str, object] | None = None
    lookup_version: str = field(default_factory=lambda: version("uyedig"))
    source_outcomes: dict[str, SourceOutcome] = field(default_factory=dict)
    cover_override: CoverOverride | None = None
    cover_failures: list[CoverFailure] = field(default_factory=list)
    no_identity: str | None = None

    @property
    def selects_cover(self) -> bool:
        """Whether the outcome can carry a cover: a match or a curated absence."""
        return self.status == "matched" or self.no_identity is not None


@dataclass(frozen=True, slots=True)
@final
class EnrichBatch:
    """Selected work and progress callback for one tracked batch."""

    part_keys: Collection[str]
    on_part: Callable[[LookupPart, CacheEntry], None]
    refresh: bool = False


@final
class LookupCache:
    """JSON cache of lookups, prepared file paths, and committed release keys."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.sources = ALBUM_LOOKUP_SOURCES
        self.entries: dict[str, CacheEntry] = {}
        self.prepared: dict[str, dict[str, object]] = {}
        self.committed: set[str] = set()
        self._load()

    def _load(self) -> None:
        if not self.path.exists():
            return
        data = json.loads(self.path.read_text())
        if data.get("version") not in {4, CACHE_VERSION}:
            raise ImportFailureError(f"Cache {self.path} has an unsupported version")
        for key, raw in data.get("entries", {}).items():
            self.entries[key] = CacheEntry(
                status=raw["status"],
                request=raw.get("request", {}),
                result=raw.get("result"),
                reason=raw.get("reason"),
                attempts=raw.get("attempts", 1),
                updated_at=raw.get("updated_at", ""),
                cover=raw.get("cover"),
                lookup_version=raw.get("lookup_version", ""),
                source_outcomes=raw.get("source_outcomes", {})
                if data["version"] == CACHE_VERSION
                else {},
                cover_override=CoverOverride(**raw["cover_override"])
                if raw.get("cover_override") is not None
                else None,
                cover_failures=raw.get("cover_failures", []),
                no_identity=raw.get("no_identity"),
            )
        self.prepared = data.get("prepared", {})
        self.committed = set(data.get("committed", []))

    def store_cover(self, choice: CoverChoice) -> str:
        """Store the downloaded winner by its SHA-256."""
        checksum = hashlib.sha256(choice.data).hexdigest()
        path = self.cover_path(checksum)
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix(".tmp")
        temporary.write_bytes(choice.data)
        temporary.replace(path)
        return checksum

    def cover_path(self, checksum: object) -> Path:
        """Resolve a validated checksum to a cached file."""
        if not isinstance(checksum, str) or re.fullmatch(r"[a-f0-9]{64}", checksum) is None:
            raise ImportFailureError("Invalid cached cover checksum")
        return self.path.with_suffix(".artwork") / checksum

    def save(self) -> None:
        """Write the cache atomically at its configured path."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        data = {
            "version": CACHE_VERSION,
            "entries": {
                key: {
                    "status": entry.status,
                    "request": entry.request,
                    "result": entry.result,
                    "reason": entry.reason,
                    "attempts": entry.attempts,
                    "updated_at": entry.updated_at,
                    "cover": entry.cover,
                    "lookup_version": entry.lookup_version,
                    "source_outcomes": entry.source_outcomes,
                    **(
                        {
                            "cover_override": {
                                "url": entry.cover_override.url,
                                "source_url": entry.cover_override.source_url,
                            }
                        }
                        if entry.cover_override is not None
                        else {}
                    ),
                    **({"cover_failures": entry.cover_failures} if entry.cover_failures else {}),
                    **({"no_identity": entry.no_identity} if entry.no_identity is not None else {}),
                }
                for key, entry in self.entries.items()
            },
            "prepared": self.prepared,
            "committed": sorted(self.committed),
        }
        temporary = self.path.with_suffix(f"{self.path.suffix}.tmp")
        temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2))
        temporary.replace(self.path)


def digest(path: Path) -> str:
    """Return the SHA-256 hex digest of a file."""
    value = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            value.update(chunk)
    return value.hexdigest()


def parse_moment(raw: object) -> datetime | None:
    """Parse an aware ISO 8601 timestamp, or return None."""
    if not isinstance(raw, str) or not raw:
        return None
    moment = datetime.fromisoformat(raw)
    if moment.tzinfo is None:
        raise ImportFailureError(f"Date {raw!r} has no time zone")
    return moment.astimezone(UTC)


def validate_ledger(ledger: Mapping[str, object], paths: Paths) -> list[PlannedCard]:
    """Reconcile the ledger with both source files and validate every card."""
    if ledger.get("format_version") != FORMAT:
        raise ImportFailureError(
            f"Ledger format is {ledger.get('format_version')!r}, expected {FORMAT}"
        )
    inputs = ledger.get("inputs")
    if not isinstance(inputs, dict):
        raise ImportFailureError("Ledger has no inputs")
    decisions = dict(zip(("posts", "playlists"), ledger_maps(ledger), strict=True))
    sources: dict[str, list[dict[str, object]]] = {}
    for name, path in (("posts", paths.posts), ("playlists", paths.playlists)):
        expected = inputs.get(name, {}).get("sha256")
        actual = digest(path)
        if expected != actual:
            raise ImportFailureError(f"{path} has sha256 {actual}, ledger expects {expected}")
        sources[name] = json.loads(path.read_bytes())[name]
    cards = planned_cards(ledger)
    if len({card.release_key for card in cards}) != len(cards):
        raise ImportFailureError("Duplicate release keys")
    for name, rows in sources.items():
        validate_decisions(name, rows, decisions[name], cards)
    validate_texts(ledger.get("texts"), decisions["posts"])
    return cards


def vk_moment(raw: object) -> datetime | None:
    """Read VK Unix seconds, treating invalid values as undated."""
    seconds = optional_int(raw)
    if seconds is None or seconds <= 0:
        return None
    try:
        return datetime.fromtimestamp(seconds, UTC)
    except OverflowError, OSError, ValueError:
        return None


def validate_decisions(
    name: str,
    rows: Sequence[Mapping[str, object]],
    decisions: Mapping[str, object],
    cards: Sequence[PlannedCard],
) -> None:
    """Check source coverage, reverse links, and historical timestamps."""
    ids = {str(row["id"]) for row in rows}
    if len(ids) != len(rows) or ids != decisions.keys():
        raise ImportFailureError(f"{name}: source IDs do not match ledger decisions")
    links: dict[str, set[str]] = defaultdict(set)
    is_post = name == "posts"
    for card in cards:
        source_ids = (
            [post.vk_id for post in card.texts]
            if is_post
            else [str(playlist["id"]) for playlist in card.source_playlists]
        )
        for source_id in source_ids:
            links[source_id].add(card.release_key)
    for row in rows:
        source_id = str(row["id"])
        decision = decisions[source_id]
        if not isinstance(decision, dict):
            raise ImportFailureError(f"{name}: malformed decision for {source_id}")
        validate_outcome(source_id, decision, links[source_id])
        date = decision.get("posted_at" if is_post else "updated_at")
        try:
            parsed = parse_moment(date)
        except ValueError as exc:
            raise ImportFailureError(f"{name}: invalid date for {source_id}") from exc
        if parsed != vk_moment(row.get("timestamp" if is_post else "update_time")):
            raise ImportFailureError(f"{name}: date disagrees with VK export for {source_id}")


def validate_outcome(source_id: str, decision: Mapping[str, object], linked: set[str]) -> None:
    """Check that the decision agrees with the release links."""
    if decision.get("release_keys") != sorted(linked):
        raise ImportFailureError(f"Inconsistent release links for {source_id}")
    if decision.get("outcome") != ("included" if linked else "excluded") or (
        not linked and not decision.get("reason_code")
    ):
        raise ImportFailureError(f"Incomplete decision for {source_id}")


def validate_texts(raw: object, posts: Mapping[str, object]) -> None:
    """Require one valid text per referenced source post."""
    if not isinstance(raw, dict):
        raise ImportFailureError("Ledger has no text map")
    expected: set[str] = set()
    for post_id, post in posts.items():
        ids = post.get("text_ids", []) if isinstance(post, dict) else []
        if not ids:
            continue
        text_id = f"post:{post_id}"
        entry = raw.get(text_id)
        if ids != [text_id] or not isinstance(entry, dict) or entry.get("post_id") != post_id:
            raise ImportFailureError(f"Inconsistent source text for {post_id}")
        if not isinstance(entry.get("body"), dict):
            raise ImportFailureError(f"Missing body for source text {text_id}")
        expected.add(text_id)
    if expected != raw.keys():
        raise ImportFailureError("Ledger contains unlinked source texts")


def ledger_maps(ledger: Mapping[str, object]) -> tuple[dict[str, object], dict[str, object]]:
    """Return the post and playlist decision maps."""
    posts = ledger.get("posts")
    playlists = ledger.get("playlists")
    if not isinstance(posts, dict) or not isinstance(playlists, dict):
        raise ImportFailureError("Ledger has no post or playlist decisions")
    return posts, playlists


def optional_int(value: object) -> int | None:
    """Return an integer, or None for another value."""
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def optional_str(value: object) -> str | None:
    """Return a non-empty string, or None."""
    return str(value) if value else None


def planned_cards(ledger: Mapping[str, object]) -> list[PlannedCard]:
    """Build the sorted release plan from the ledger."""
    posts, playlists = ledger_maps(ledger)
    texts = ledger.get("texts", {})
    releases = ledger.get("releases", {})
    if not isinstance(texts, dict) or not isinstance(releases, dict):
        raise ImportFailureError("Ledger has no texts or releases")
    cards: list[PlannedCard] = []
    for key, release in releases.items():
        try:
            card = planned_card(key, release, posts, playlists, texts)
        except (KeyError, TypeError, ValueError, InvalidInputError) as exc:
            raise ImportFailureError(f"Release {key} is malformed: {exc}") from exc
        cards.append(card)
    return sorted(cards, key=lambda card: card.release_key)


def source_posts_for(
    key: str,
    post_ids: Sequence[str],
    posts: Mapping[str, object],
    texts: Mapping[str, object],
) -> list[SourcePost]:
    """Build the source posts of a release, oldest first, and validate their text."""
    result: list[SourcePost] = []
    for post_id in post_ids:
        post = posts.get(post_id)
        if not isinstance(post, dict):
            raise ImportFailureError(f"Post {post_id} has no decision")
        if post.get("outcome") != "included":
            raise ImportFailureError(f"Post {post_id} is excluded but linked to {key}")
        text_ids = post.get("text_ids")
        text = next(
            (
                texts[str(text_id)]
                for text_id in (text_ids if isinstance(text_ids, list) else [])
                if isinstance(texts.get(str(text_id)), dict)
            ),
            None,
        )
        body = text.get("body") if isinstance(text, dict) else None
        if body is not None:
            parse_body(body)
        result.append(
            SourcePost(
                vk_id=post_id,
                url=str(post.get("post_url") or f"https://vk.com/wall{post_id}"),
                published_at=parse_moment(post.get("posted_at")),
                signature=str(post["signer"]) if post.get("signer") else None,
                body=body,
            )
        )
    result.sort(
        key=lambda post: (
            post.published_at is None,
            post.published_at or datetime.min.replace(tzinfo=UTC),
            post.vk_id,
        )
    )
    return result


def source_playlists_for(
    playlist_ids: Sequence[str], playlists: Mapping[str, object]
) -> tuple[dict[str, object], ...]:
    """Build the playlist source list recorded on the archive card."""
    result: list[dict[str, object]] = []
    for playlist_id in playlist_ids:
        row = playlists.get(playlist_id)
        if not isinstance(row, dict) or row.get("outcome") != "included":
            raise ImportFailureError(f"Playlist {playlist_id} has no included decision")
        result.append(
            {
                "id": playlist_id,
                "url": row.get("url"),
                "title": row.get("title"),
                "updated_at": row.get("updated_at"),
            }
        )
    return tuple(result)


def release_identity(release: Mapping[str, object]) -> tuple[str, str]:
    """Return the confirmed artist and title of a release row."""
    artists = release.get("artists")
    title = release.get("title")
    if not isinstance(artists, list) or not artists:
        raise ImportFailureError("Every release needs an artist")
    if not isinstance(title, str) or not title:
        raise ImportFailureError("Every release needs a title")
    return str(artists[0]), title


def release_sources(release: Mapping[str, object]) -> tuple[list[str], list[str]]:
    """Return the source post and playlist ids of a release row."""
    sources = release.get("sources")
    if not isinstance(sources, dict):
        raise ImportFailureError("Release has no sources")
    return (
        [str(item) for item in sources.get("posts", [])],
        [str(item) for item in sources.get("playlists", [])],
    )


def _query_text(value: object, key: str, index: int) -> str | None:
    if value is not None and (not isinstance(value, str) or not value.strip()):
        raise ValueError(f"part {index} {key} must be a non-empty string or null")
    return value


def _part_year(value: object, key: str, index: int) -> int | None:
    year = optional_int(value)
    if value is not None and year is None:
        raise ValueError(f"part {index} {key} must be an integer or null")
    return year


def _query_url(value: object, index: int) -> str | None:
    url = _query_text(value, "url_query", index)
    if url is None:
        return None
    error = f"part {index} url_query must be a supported HTTPS release URL"
    parts = urlsplit(url.strip())
    if parts.scheme != "https" or not parts.hostname or parts.netloc != parts.hostname:
        raise ValueError(error)
    host = parts.hostname.removeprefix("www.")
    if host.endswith(".bandcamp.com"):
        host = "bandcamp.com"
    path = RELEASE_URL_PATHS.get(host)
    if path is None or re.fullmatch(path, parts.path) is None:
        raise ValueError(error)
    if host == "music.apple.com" and "i" in httpx.QueryParams(parts.query):
        raise ValueError(error)
    return parts._replace(query="", fragment="").geturl()


def _cover_url(value: object, field_name: str, index: int) -> str:
    if isinstance(value, str) and len(value) <= MAX_URL:
        parts = urlsplit(value.strip())
        if parts.scheme == "https" and parts.hostname and parts.netloc == parts.hostname:
            return parts._replace(fragment="").geturl()
    raise ValueError(f"part {index} cover_override.{field_name} must be a public HTTPS URL")


def _cover_override(value: object, index: int) -> CoverOverride | None:
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ValueError(f"part {index} cover_override must be an object")
    return CoverOverride(
        _cover_url(value.get("url"), "url", index),
        _cover_url(value.get("source_url"), "source_url", index),
    )


def parse_parts(raw: object) -> tuple[Part, ...]:
    """Validate explicitly supplied catalog identities."""
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_PARTS:
        raise ValueError(f"parts must be an array of 1-{MAX_PARTS} releases")
    parts: list[Part] = []
    for index, item in enumerate(raw, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"part {index} must be an object")
        artist, title, year, label = (item.get(key) for key in ("artist", "title", "year", "label"))
        if not isinstance(artist, str) or not artist.strip():
            raise ValueError(f"part {index} needs a non-empty artist")
        if not isinstance(title, str) or not title.strip():
            raise ValueError(f"part {index} needs a non-empty title")
        if label is not None and not isinstance(label, str):
            raise ValueError(f"part {index} label must be a string or null")
        no_identity = _query_text(item.get("no_identity"), "no_identity", index)
        if no_identity is not None and item.get("url_query") is not None:
            raise ValueError(f"part {index} cannot combine no_identity with url_query")
        parts.append(
            Part(
                artist,
                title,
                _part_year(year, "year", index),
                label,
                artist_query=_query_text(item.get("artist_query"), "artist_query", index),
                title_query=_query_text(item.get("title_query"), "title_query", index),
                year_query=_part_year(item.get("year_query"), "year_query", index),
                label_query=_query_text(item.get("label_query"), "label_query", index),
                url_query=_query_url(item.get("url_query"), index),
                catalog_number_query=_query_text(
                    item.get("catalog_number_query"), "catalog_number_query", index
                ),
                cover_override=_cover_override(item.get("cover_override"), index),
                no_identity=no_identity,
            )
        )
    return tuple(parts)


def planned_card(
    key: str,
    release: Mapping[str, object],
    posts: Mapping[str, object],
    playlists: Mapping[str, object],
    texts: Mapping[str, object],
) -> PlannedCard:
    """Build one release plan and validate its sources and text."""
    if any(key in release for key in QUERY_FIELDS):
        raise ValueError("Query overrides must be defined inside parts")
    if "cover_override" in release:
        raise ValueError("Cover overrides must be defined inside parts")
    if "no_identity" in release:
        raise ValueError("no_identity must be defined inside parts")
    artist, title = release_identity(release)
    year = optional_int(release.get("year"))
    label = optional_str(release.get("label"))
    post_ids, playlist_ids = release_sources(release)
    source_posts = source_posts_for(key, post_ids, posts, texts)
    source_playlists = source_playlists_for(playlist_ids, playlists)
    raw_links = release.get("links")
    links = tuple(
        link
        for link in (raw_links if isinstance(raw_links, list) else [])
        if isinstance(link, dict) and link.get("url")
    )
    raw_tags = release.get("tags")
    tags = tuple(
        str(tag) for tag in (raw_tags if isinstance(raw_tags, list) else []) if str(tag).strip()
    )
    card = PlannedCard(
        release_key=str(release.get("release_key") or key),
        artist=artist,
        title=title,
        year=year,
        label=label,
        tags=tags,
        links=links,
        texts=tuple(source_posts),
        published_at=parse_moment(release.get("published_at")),
        date_source=str(release.get("date_source") or "none"),
        date_reason=optional_str(release.get("date_reason")),
        source_playlists=source_playlists,
        primary_post_id=max(
            source_posts,
            key=lambda post: (post.published_at or datetime.min.replace(tzinfo=UTC), post.vk_id),
        ).vk_id
        if source_posts
        else None,
        parts=parse_parts(release["parts"])
        if "parts" in release
        else (Part(artist, title, year, label),),
    )
    post_date = max((post.published_at for post in source_posts if post.published_at), default=None)
    dates = [parse_moment(playlist["updated_at"]) for playlist in source_playlists]
    playlist_date = max((date for date in dates if date is not None), default=None)
    date_source = "post" if post_date else "playlist" if playlist_date else "none"
    if card.published_at != (post_date or playlist_date) or card.date_source != date_source:
        raise ImportFailureError(f"Release {key} has an inconsistent historical date")
    if not (card.artist.strip() and card.title.strip() and (source_posts or source_playlists)):
        raise ImportFailureError(f"Release {key} is missing its identity or sources")
    try:
        build_tech(card, None)
    except InvalidInputError as exc:
        raise ImportFailureError(f"Release {key} has invalid tech metadata: {exc}") from exc
    return card


def select_cards(
    cards: Sequence[PlannedCard], keys: Sequence[str] | None, limit: int | None
) -> list[PlannedCard]:
    """Filter the plan by release keys and a limit."""
    selected = list(cards)
    if keys:
        known = {card.release_key for card in cards}
        missing = sorted(set(keys) - known)
        if missing:
            raise ImportFailureError(f"Unknown release keys: {', '.join(missing)}")
        selected = [card for card in selected if card.release_key in set(keys)]
    if limit is not None:
        selected = selected[: max(limit, 0)]
    return selected


def database_url(explicit: str | None) -> str:
    """Resolve the target database DSN from the argument or settings."""
    if explicit:
        return explicit
    settings = load_settings().database
    secret = settings.migration_url or settings.url
    if secret is None:
        raise ImportFailureError("Pass --database-url or set UYEPRESS_DATABASE__URL")
    return secret.get_secret_value()


def open_session(url: str) -> Session:
    """Open one synchronous target session without a connection pool."""
    engine = create_engine(with_driver(url, MIGRATION_DRIVER), poolclass=NullPool)
    return sessionmaker(engine, expire_on_commit=False)()


def result_from_json(data: Mapping[str, object]) -> LookupResult:
    """Rebuild lookup facts from the cache."""
    artist = optional_str(data.get("artist"))
    title = optional_str(data.get("title"))
    date = optional_str(data.get("date"))
    raw_labels = data.get("labels")
    labels = tuple(str(item) for item in (raw_labels if isinstance(raw_labels, list) else []))
    raw_tags = data.get("tags")
    tags = tuple(
        TagCandidate(
            name=str(item["name"]),
            kind=str(item["kind"]),
            weight=item.get("weight") if isinstance(item.get("weight"), int | float) else None,
            source_count=int(item.get("source_count", 0)),
        )
        for item in (raw_tags if isinstance(raw_tags, list) else [])
        if isinstance(item, dict)
    )
    raw_links = data.get("links")
    links = tuple(
        LinkCandidate(
            service=str(item["service"]),
            url=str(item["url"]),
            target=str(item.get("target", "album")),
            source_count=int(item.get("source_count", 0)),
        )
        for item in (raw_links if isinstance(raw_links, list) else [])
        if isinstance(item, dict)
    )
    dossier = data.get("dossier_json")
    raw_covers = data.get("cover_candidates")
    covers = tuple(
        CoverCandidate(
            url=str(item["url"]),
            width=item.get("width") if isinstance(item.get("width"), int) else None,
            height=item.get("height") if isinstance(item.get("height"), int) else None,
            source=str(item.get("source", "uyedig")),
        )
        for item in (raw_covers if isinstance(raw_covers, list) else [])
        if isinstance(item, dict)
    )
    return LookupResult(
        artist=artist,
        title=title,
        date=date,
        labels=labels,
        tags=tags,
        links=links,
        dossier_json=dossier if isinstance(dossier, dict) else {},
        # Entries cached before the rename hold `deadwax_version`.
        uyedig_version=str(data.get("uyedig_version", data.get("deadwax_version", ""))),
        cover_candidates=covers,
    )


def result_to_json(result: LookupResult) -> dict[str, object]:
    """Serialize lookup facts for the cache."""
    return {
        "artist": result.artist,
        "title": result.title,
        "date": result.date,
        "labels": list(result.labels),
        "tags": [
            {
                "name": tag.name,
                "kind": tag.kind,
                "weight": tag.weight,
                "source_count": tag.source_count,
            }
            for tag in result.tags
        ],
        "links": [
            {
                "service": link.service,
                "url": link.url,
                "target": link.target,
                "source_count": link.source_count,
            }
            for link in result.links
        ],
        "cover_candidates": [
            {
                "url": candidate.url,
                "width": candidate.width,
                "height": candidate.height,
                "source": candidate.source,
            }
            for candidate in result.cover_candidates
        ],
        "dossier_json": result.dossier_json,
        "uyedig_version": result.uyedig_version,
    }


def normalized(value: str) -> str:
    """Fold Latin accents, case, and punctuation for identity matching."""
    return " ".join(re.sub(r"[^\w\s]|_", " ", fold(value)).split())


def artist_key(value: str) -> str:
    """Canonicalize explicit compilation credits for identity matching."""
    key = normalized(value)
    return "va" if key in {"v a", "various", "various artists"} else key


def strip_suffix_words(words: list[str], drop: frozenset[str]) -> list[str]:
    """Drop corporate suffix words from the end of a credit."""
    while words and words[-1] in drop:
        words = words[:-1]
    return words


def _canonical_label(label: str) -> str:
    return (
        "self-released"
        if normalized(label) in {"not on label", "no label", "self released"}
        else label
    )


def _label_words(label: str) -> list[str]:
    """Split a canonical label into normalized words with Cyrillic letters transliterated."""
    latin = CYRILLIC.sub(
        lambda match: TRANSLITERATION.get(match[0], match[0]), _canonical_label(label).casefold()
    )
    return normalized(latin).split()


def label_matches(found: str, curated: str, artist: str = "") -> bool:
    """Confirm a label against corporate suffixes, function words, and joint credits.

    The names match when they agree normalized, with or without spaces, when
    they agree with trailing corporate suffix words or pure function words
    dropped, or when one credit contains the other, as joint ventures and
    catalog listings do. The artist's own name also matches a self-release.
    """
    curated_words, found_words = _label_words(curated), _label_words(found)
    if not curated_words or not found_words:
        return False
    curated_name, found_name = "".join(curated_words), "".join(found_words)
    own_names = {"selfreleased", "".join(_label_words(artist))}
    if curated_name == found_name or {curated_name, found_name} <= own_names:
        return True
    curated_core = strip_suffix_words(curated_words, LABEL_SUFFIX_WORDS)
    found_core = strip_suffix_words(found_words, LABEL_SUFFIX_WORDS)
    if curated_core and "".join(curated_core) == "".join(found_core):
        return True
    curated_plain = [word for word in curated_words if word not in LABEL_STOP_WORDS]
    found_plain = [word for word in found_words if word not in LABEL_STOP_WORDS]
    if curated_plain and curated_plain == found_plain:
        return True
    return bool(curated_core and found_core) and (
        set(curated_core) <= set(found_core) or set(found_core) <= set(curated_core)
    )


def _credit_matches(curated_key: str, found_key: str) -> bool:
    """Check a leading article and one collaborator credit list containing the other."""
    curated_words, found_words = curated_key.split(), found_key.split()
    for words, other in ((curated_words, found_words), (found_words, curated_words)):
        if words[0] == "the" and len(words) > 1 and words[1:] == other:
            return True
        credit = {word for word in words if word not in CONNECTOR_WORDS}
        other_credit = {word for word in other if word not in CONNECTOR_WORDS}
        if min(len(credit), len(other_credit)) >= MIN_NAME_WORDS and (
            credit <= other_credit or other_credit <= credit
        ):
            return True
    return False


def artist_matches(curated: str, found: str) -> bool:
    """Confirm an artist against aliases, articles, and collaborator credits.

    The exact normalized credit matches, as does a parenthesized alias of the
    curated credit, a leading article on either side, and one collaborator
    credit list containing the other with enough names on the shorter side.
    """
    curated_key, found_key = artist_key(curated), artist_key(found)
    if curated_key == found_key:
        return True
    if not curated_key or not found_key:
        return False
    without_aliases = artist_key(re.sub(r"\([^)]*\)", " ", curated))
    aliases = (artist_key(alias) for alias in re.findall(r"\(([^)]*)\)", curated))
    if found_key == without_aliases or found_key in aliases:
        return True
    return _credit_matches(curated_key, found_key)


def title_core(value: str) -> list[str]:
    """Strip edition qualifiers and release-format suffixes from a title."""
    words = re.sub(r"\s*[(\[][^)\]]*[)\]]", " ", value)
    return normalized(FORMAT_SUFFIX.sub("", words.strip())).split()


def _remix_conflict(curated: str, found: str) -> bool:
    if bool(WITH_REMIXES.search(curated)) != bool(WITH_REMIXES.search(found)):
        return True
    versions = (parse_title(curated).version, parse_title(found).version)
    remix = tuple(version.kind is VersionKind.REMIX for version in versions)
    if remix[0] != remix[1]:
        return True
    if not remix[0]:
        return False
    left, right = (
        set(normalized(version.detail or "").split()) - REMIX_WORDS for version in versions
    )
    return bool(left and right and left != right)


def _prefix_matches(curated_core: list[str], found_core: list[str]) -> bool:
    """Check a leading article or one alias word in front of either title."""
    for words, other in ((curated_core, found_core), (found_core, curated_core)):
        if words[0] == "the" and len(words) > 1 and words[1:] == other:
            return True
        if len(other) >= MIN_NAME_WORDS and len(words) == len(other) + 1 and words[1:] == other:
            return True
    return False


def _series_segment(raw: str, other: list[str]) -> bool:
    """Check a series prefix before a colon against the other title."""
    if ":" not in raw:
        return False
    segment = title_core(raw.rsplit(":", 1)[-1])
    return len(segment) >= MIN_NAME_WORDS and segment == other


def _typographic_title(value: str) -> str:
    title = normalized(TITLE_AMPERSAND.sub(" and ", FORMAT_SUFFIX.sub("", value.strip())))
    return CATALOG_TITLE.sub(r"\1 \2", title)


def title_matches(curated: str, found: str) -> bool:
    """Confirm a title against edition qualifiers, articles, and series prefixes.

    The normalized titles match after bracketed edition qualifiers and
    release-format suffixes are dropped. A leading article, one leading alias
    word, and a series prefix before a colon are also accepted on either side.
    """
    if _remix_conflict(curated, found):
        return False
    exact = normalized(FORMAT_SUFFIX.sub("", curated.strip()))
    curated_core, found_core = title_core(curated), title_core(found)
    if (
        (exact and exact == normalized(FORMAT_SUFFIX.sub("", found.strip())))
        or (curated_core and curated_core == found_core)
        or (curated_core and _typographic_title(curated) == _typographic_title(found))
        or same_numbered_album_title(curated, found)
    ):
        return True
    if not curated_core or not found_core:
        return False
    if (
        len(curated_core) >= MIN_NAME_WORDS
        and found_core[:-1] == curated_core
        and re.fullmatch(r"(?:19|20)[0-9]{2}", found_core[-1])
    ):
        return True
    if _prefix_matches(curated_core, found_core):
        return True
    return _series_segment(curated, found_core) or _series_segment(found, curated_core)


def _bare_title(title: str, artist: str) -> str:
    """Drop a trailing `S/T` marker and the artist's name in front of a title."""
    bare = SELF_TITLED_MARKER.sub("", title.strip())
    for separator in ARTIST_SEPARATOR.finditer(bare):
        if normalized(bare[: separator.start()]) == normalized(artist):
            return bare[separator.end() :]
    return bare


def match_result(part: LookupPart, result: LookupResult) -> tuple[MatchStatus, str | None]:
    """Require a compatible edition identity or a verified album link from the source."""
    if part.no_identity is not None:
        return "no_match", part.no_identity
    request = release_request(part)
    if not result.artist or not result.title:
        reason = "uyedig found no record identity"
        if SELF_TITLED.fullmatch((part.title_query or part.title).strip()):
            reason += f' (verify the self-titled release "{request["artist"]}" against the source)'
        return "no_match", reason
    identity = result.dossier_json.get("identity", {})
    if not isinstance(identity, dict) or identity.get("kind") not in {"record", "album"}:
        return "no_match", "uyedig identity is not an album"
    linked = any(
        link.url in part.listening_urls and link.target == "album" for link in result.links
    )
    year, label = request["year"], request["label"]
    found_year = re.match(r"^(\d{4})", result.date or "")
    date_conflict = year is not None and found_year is not None and year != int(found_year.group(1))
    artist_ok = artist_matches(request["artist"], result.artist)
    title_ok = title_matches(request["album"], result.title) or title_matches(
        _bare_title(request["album"], request["artist"]),
        _bare_title(result.title, request["artist"]),
    )
    label_conflict = (
        bool(label)
        and bool(result.labels)
        and not any(
            label_matches(found_label, label or "", request["artist"])
            for found_label in result.labels
        )
    )
    if (artist_ok and title_ok and not label_conflict) or linked:
        note = f"found {result.date}; ledger year {year}" if date_conflict else None
        return "matched", note
    conflicts = ", ".join(
        field
        for field, rejected in (
            ("artist", not artist_ok),
            ("title", not title_ok),
            ("label", label_conflict),
        )
        if rejected
    )
    return "no_match", (
        f"Unconfirmed edition: {result.artist} — {result.title} ({result.date or 'undated'})"
        f" [{conflicts}]"
    )


def author_tags(card: PlannedCard) -> tuple[str, ...]:
    """Normalize the author hashtags, without duplicates."""
    tags = (normalize_hashtag(tag) for tag in card.tags)
    return tuple(dict.fromkeys(tag for tag in tags if tag))


def service_of(url: str) -> str | None:
    """Map a listening URL to a tech-part service."""
    host = (urlsplit(url).hostname or "").casefold()
    for service, names in (
        ("bandcamp", ("bandcamp.com",)),
        ("spotify", ("spotify.com",)),
        ("apple", ("music.apple.com", "itunes.apple.com")),
        ("yandex", ("music.yandex.ru", "music.yandex.com")),
        ("youtube", ("youtube.com", "youtu.be", "music.youtube.com")),
    ):
        if any(host == name or host.endswith(f".{name}") for name in names):
            return service
    return None


def author_links(
    card: PlannedCard, slots: Sequence[LinkSlot]
) -> tuple[tuple[LinkSlot, ...], tuple[ExtraLink, ...]]:
    """Let verified author links override the uyedig slots."""
    updates: dict[str, str] = {}
    extras: list[ExtraLink] = []
    for link in card.links:
        if link.get("type") not in {"listen", "external"}:
            continue
        url = str(link.get("url", ""))
        parts = urlsplit(url)
        if parts.scheme not in {"https", "http"} or not parts.hostname or len(url) > MAX_URL:
            raise InvalidInputError(f"Invalid source URL: {url}")
        service = service_of(url)
        if service is not None and service not in updates:
            updates[service] = url
        elif url not in updates.values() and all(item.url != url for item in extras):
            extras.append(ExtraLink(f"Original link {len(extras) + 1}", url))
    ordered = tuple(
        replace(slot, url=updates[slot.service]) if slot.service in updates else slot
        for slot in slots
    )
    return ordered, tuple(extras)


def build_tech(card: PlannedCard, result: LookupResult | None) -> tuple[TechPart, TechPart]:
    """Build the edited and dossier-derived tech parts."""
    label = _canonical_label(card.label) if card.label is not None else None
    source = initial_tech(card.artist, card.title, card.year, label)
    auto = (
        derive_tech(result, card.artist, card.title, card.year, label)
        if result is not None
        else source
    )
    tags = author_tags(card)
    if len(card.parts) == 1 and card.parts[0].has_query_override:
        auto = replace(source, tags=auto.tags, links=auto.links)
    if auto.label is not None:
        auto = replace(auto, label=_canonical_label(auto.label))
    tech = replace(auto, artist=source.artist, title=source.title, tags=tags or auto.tags)
    links, extras = author_links(card, tech.links)
    return normalize_tech(replace(tech, links=links, extra_links=extras)), auto


def image_dimensions(data: bytes) -> tuple[int, int]:
    """Measure the decoded cover before resize."""
    with open_image(data) as image:
        return ImageOps.exif_transpose(image).size


async def choose_cover(
    candidates: Sequence[CoverCandidate],
    downloader: CoverDownloader,
    *,
    failures: list[CoverFailure] | None = None,
) -> CoverChoice | None:
    """Pick the usable front cover with the largest original area."""
    winner: CoverChoice | None = None
    seen: set[str] = set()
    for candidate in candidates:
        if candidate.url in seen:
            continue
        seen.add(candidate.url)
        try:
            if candidate.url in PLACEHOLDER_COVERS:
                raise CoverDownloadError("is a placeholder for a missing cover")
            data = await downloader.fetch(candidate.url)
            width, height = await asyncio.to_thread(image_dimensions, data)
            if winner is None or width * height > winner.width * winner.height:
                await asyncio.to_thread(normalize, data)
                winner = CoverChoice(candidate.url, candidate.source, width, height, data)
        except (CoverDownloadError, InvalidImageError, OSError) as exc:
            if failures is not None:
                reason = str(exc).replace(candidate.url, "").strip() or type(exc).__name__
                failures.append(
                    {
                        "url": _diagnostic_url(candidate.url) or "",
                        "source": candidate.source,
                        "reason": reason,
                    }
                )
            continue
    return winner


def retry_delay(reason: str, attempt: int) -> float:
    """Back off exponentially, or honor a Retry-After in the message."""
    match = RETRY_AFTER.search(reason)
    if match:
        return min(float(match.group(1)), RETRY_MAX)
    return min(RETRY_BASE**attempt, RETRY_MAX)


def futile_retry(reason: str, delay: float) -> bool:
    """Check whether a rate-limited source can recover before the next attempt.

    A source that asked to wait longer than the scheduled backoff stays limited
    at the next attempt, so retrying would only hammer its rolling window.
    """
    return any(float(wait) > delay for wait in RATE_LIMIT_WAIT.findall(reason))


def source_retry_at(raw: object) -> datetime | None:
    """Read an optional structured deadline from uyedig or the cache."""
    try:
        return parse_moment(raw)
    except ValueError, ImportFailureError:
        return None


def latest_retry_at(outcomes: Collection[SourceOutcome]) -> datetime | None:
    """Return when all deferred sources for a release can run again."""
    deadlines = (
        source_retry_at(outcome.get("retry_at"))
        for outcome in outcomes
        if outcome["status"] == "failed"
    )
    return max((deadline for deadline in deadlines if deadline is not None), default=None)


def failed_outcome(
    failed: Sequence[SourceDiagnostic], global_errors: Sequence[str]
) -> SourceOutcome:
    """Record a source failure and its latest known retry deadline."""
    outcome: SourceOutcome = {
        "status": "failed",
        "reason": "; ".join([*global_errors, *(item.reason for item in failed)]),
    }
    if failed:
        failures: list[SourceFailure] = []
        for item in failed:
            failure: SourceFailure = {"kind": item.kind}
            if item.url is not None:
                failure["url"] = item.url
            failures.append(failure)
        outcome["failures"] = failures
    deadline = max((item.retry_at for item in failed if item.retry_at is not None), default=None)
    if deadline is not None:
        outcome["retry_at"] = deadline.isoformat()
    return outcome


def _diagnostic_url(value: object) -> str | None:
    """Keep the host and path of a public source URL."""
    if not isinstance(value, str):
        return None
    try:
        parts = urlsplit(value)
    except ValueError:
        return None
    if parts.scheme not in {"http", "https"} or parts.hostname is None:
        return None
    return urlunsplit((parts.scheme, parts.netloc.rsplit("@", 1)[-1], parts.path, "", ""))


def source_outcomes(
    sources: Sequence[str], result: LookupResult, completed: frozenset[str]
) -> dict[str, SourceOutcome]:
    """Combine confirmed adapter completions with the final dossier diagnostics."""
    diagnostics: dict[str, list[SourceDiagnostic]] = defaultdict(list)
    errors = result.dossier_json.get("errors", [])
    if isinstance(errors, list):
        for item in errors:
            if isinstance(item, dict):
                kind = str(item.get("kind"))
                reason = f"{kind}: {item['reason']}" if item.get("reason") else kind
                diagnostics[str(item.get("source"))].append(
                    SourceDiagnostic(
                        kind,
                        reason,
                        source_retry_at(item.get("retry_at")),
                        _diagnostic_url(item.get("url")),
                    )
                )
    global_errors = [
        item.reason for name, items in diagnostics.items() if name not in sources for item in items
    ]
    outcomes: dict[str, SourceOutcome] = {}
    for source in sources:
        items = diagnostics[source]
        failed = [item for item in items if item.kind not in NORMAL_SOURCE_OUTCOMES]
        if global_errors or failed:
            outcomes[source] = failed_outcome(failed, global_errors)
        elif source not in completed:
            outcomes[source] = {"status": "failed", "reason": "no adapter checkpoint"}
        elif items:
            reason = "; ".join(item.reason for item in items)
            outcomes[source] = {"status": "absent", "reason": reason}
        else:
            outcomes[source] = {"status": "ok", "reason": None}
    return outcomes


def release_request(part: LookupPart) -> AlbumLookupRequest:
    """Return the inputs sent to uyedig for this release."""
    artist = part.artist_query if part.artist_query is not None else part.artist
    title = part.title_query if part.title_query is not None else part.title
    request: AlbumLookupRequest = {
        "artist": artist,
        "album": artist if SELF_TITLED.fullmatch(title.strip()) else title,
        "year": part.year_query if part.year_query is not None else part.year,
        "label": part.label_query if part.label_query is not None else part.label,
    }
    if part.url_query is not None:
        request["url"] = part.url_query
    if part.catalog_number_query is not None:
        request["catalog_number"] = part.catalog_number_query.strip()
    return request


@final
class ReleaseCheckpoints:
    """Atomic per-part storage for replayable adapter outputs."""

    def __init__(self, cache: LookupCache, part: LookupPart, request: AlbumLookupRequest) -> None:
        directory = cache.path.with_name(f"{cache.path.name}.checkpoints")
        key = hashlib.sha256(part.key.encode()).hexdigest()
        self.path = directory / f"{key}.json"
        self._binding = {
            "request": request,
            "uyedig_version": version("uyedig"),
            "sources": sorted(cache.sources),
        }
        self._entries = {self._key(entry): entry for entry in self._load()}

    @staticmethod
    def _key(entry: AdapterCheckpoint) -> tuple[str, str, str]:
        return entry.pass_, entry.source, entry.context_key

    def _load(self) -> tuple[AdapterCheckpoint, ...]:
        try:
            data = json.loads(self.path.read_text())
            if not isinstance(data, dict) or data.get("binding") != self._binding:
                return ()
            entries = data.get("entries")
            if not isinstance(entries, list):
                return ()
            return tuple(AdapterCheckpoint.model_validate(entry) for entry in entries)
        except FileNotFoundError, ValueError:
            return ()

    def entries(self) -> tuple[AdapterCheckpoint, ...]:
        """Snapshot the checkpoints before starting a lookup."""
        return tuple(self._entries.values())

    def save(self, entry: AdapterCheckpoint) -> None:
        """Save a terminal result before the next await in the lookup."""
        if entry.outcome == "failed":
            return
        self._entries[self._key(entry)] = entry
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix(".tmp")
        data = {
            "binding": self._binding,
            "entries": [saved.model_dump(mode="json") for saved in self._entries.values()],
        }
        temporary.write_text(json.dumps(data, ensure_ascii=False))
        temporary.replace(self.path)

    def clear(self) -> None:
        """Remove checkpoints after committing the dossier or before starting fresh."""
        self.path.unlink(missing_ok=True)
        self._entries.clear()


async def lookup_from_checkpoints(
    lookup: ArchiveLookup, request: AlbumLookupRequest, checkpoints: ReleaseCheckpoints
) -> tuple[LookupResult, frozenset[str]]:
    """Restart from scratch if uyedig rejects a saved checkpoint set."""
    saved = checkpoints.entries()
    try:
        return await lookup.lookup_archive(request, resume=saved, on_checkpoint=checkpoints.save)
    except InvalidQueryError:
        if not saved:
            raise
        checkpoints.clear()
        return await lookup.lookup_archive(request, resume=(), on_checkpoint=checkpoints.save)


def pending_sources(entry: CacheEntry) -> dict[str, str]:
    """Return the sources that still require a confirmed outcome."""
    return {
        name: outcome["reason"] or "no confirmed outcome"
        for name, outcome in entry.source_outcomes.items()
        if outcome["status"] not in {"ok", "absent"}
    }


def save_entry(cache: LookupCache, part: LookupPart, entry: CacheEntry) -> None:
    """Checkpoint one release before waiting or starting another operation."""
    cache.entries[part.key] = entry
    cache.save()


async def lookup_with_retries(
    lookup: ArchiveLookup, part: LookupPart, previous: CacheEntry | None, cache: LookupCache
) -> CacheEntry:
    """Retry unresolved adapters and record the outcome of every attempt."""
    request = release_request(part)
    checkpoints = ReleaseCheckpoints(cache, part, request)
    count = previous.attempts if previous is not None else 0
    if previous is not None and previous.status == "no_match":
        checkpoints.clear()
        save_entry(cache, part, CacheEntry(status="failed", request=request, attempts=count))
    for attempt in range(1, MAX_ATTEMPTS + 1):
        result: LookupResult | None = None
        try:
            found, completed = await lookup_from_checkpoints(lookup, request, checkpoints)
        except Exception as exc:  # noqa: BLE001 - a lookup failure is local to this release
            reason = str(exc) or type(exc).__name__
            outcomes: dict[str, SourceOutcome] = {
                name: {"status": "failed", "reason": reason} for name in cache.sources
            }
        else:
            result = found
            outcomes = source_outcomes(cache.sources, found, completed)

        entry = CacheEntry(
            status="failed",
            request=request,
            attempts=count + attempt,
            updated_at=datetime.now(UTC).isoformat(),
            source_outcomes=outcomes,
        )
        unresolved = pending_sources(entry)
        if result is not None and not unresolved:
            status, entry.reason = match_result(part, result)
            entry.status = "cover_pending" if status == "matched" else status
            entry.result = result_to_json(result)
            save_entry(cache, part, entry)
            checkpoints.clear()
            return entry

        entry.reason = "; ".join(f"{name}: {reason}" for name, reason in unresolved.items())
        save_entry(cache, part, entry)
        if attempt < MAX_ATTEMPTS:
            delay = retry_delay(entry.reason, attempt)
            deadline = latest_retry_at(outcomes.values())
            if (
                deadline is not None and (deadline - datetime.now(UTC)).total_seconds() > delay
            ) or futile_retry(entry.reason, delay):
                break
            await asyncio.sleep(delay)
    return entry


async def enrich_card(
    lookup: ArchiveLookup,
    downloader: CoverDownloader,
    part: LookupPart,
    previous: CacheEntry | None,
    cache: LookupCache,
) -> CacheEntry:
    """Complete a release lookup and checkpoint its locally cached cover."""
    entry = (
        previous
        if previous is not None
        and previous.status in {"matched", "cover_pending"}
        and previous.result is not None
        and not pending_sources(previous)
        else await lookup_with_retries(lookup, part, previous, cache)
    )
    if entry.status not in {"matched", "cover_pending"} or entry.result is None:
        return entry
    return await finish_cover(part, entry, downloader, cache)


async def finish_cover(
    part: LookupPart, entry: CacheEntry, downloader: CoverDownloader, cache: LookupCache
) -> CacheEntry:
    """Select and checkpoint a confirmed release's cover."""
    if entry.result is None:
        raise ImportFailureError(f"Missing confirmed lookup result for {part.key}")
    override = part.cover_override
    if (
        override is None
        and entry.cover is not None
        and "source_url" not in entry.cover
        and not invalid_cached_cover(cache, entry)
    ):
        updated = replace(entry, cover_override=None)
    else:
        candidates = result_from_json(entry.result).cover_candidates
        updated = await download_cover(entry, candidates, override, downloader, cache)
    if updated != entry:
        save_entry(cache, part, updated)
    return updated


async def download_cover(
    entry: CacheEntry,
    candidates: Sequence[CoverCandidate],
    override: CoverOverride | None,
    downloader: CoverDownloader,
    cache: LookupCache,
) -> CacheEntry:
    """Download the curated cover, or the best regular candidate when it is missing or fails."""
    failures: list[CoverFailure] = []
    cover, source_url = None, None
    if override is not None:
        cover = await choose_cover(
            (CoverCandidate(override.url, None, None, "curated"),), downloader, failures=failures
        )
        source_url = override.source_url if cover is not None else None
    if cover is None:
        cover = await choose_cover(candidates, downloader, failures=failures)
    return replace(
        entry,
        status="matched",
        cover={
            "url": cover.url,
            "source": cover.source,
            "width": cover.width,
            "height": cover.height,
            "sha256": cache.store_cover(cover),
            **({"source_url": source_url} if source_url is not None else {}),
        }
        if cover is not None
        else None,
        cover_override=override,
        cover_failures=failures,
    )


async def settle_no_identity(
    part: LookupPart, downloader: CoverDownloader, cache: LookupCache
) -> CacheEntry:
    """Record a curated absence and its curated cover without a uyedig lookup."""
    previous = cache.entries.get(part.key)

    # A finished lookup stays cached, so dropping `no_identity` later needs no new one.
    entry = (
        previous
        if previous is not None
        and previous.result is not None
        and not pending_sources(previous)
        and current_lookup(part, previous, cache)
        else CacheEntry(status="no_match", request=release_request(part), attempts=0)
    )
    if (
        previous is not None
        and previous.cover is not None
        and "source_url" in previous.cover
        and previous.cover_override == part.cover_override
        and not invalid_cached_cover(cache, previous)
    ):
        entry = replace(
            entry, cover=previous.cover, cover_override=part.cover_override, cover_failures=[]
        )
    else:
        entry = await download_cover(entry, (), part.cover_override, downloader, cache)
    entry = replace(
        entry,
        status="no_match",
        reason=part.no_identity,
        no_identity=part.no_identity,
        updated_at=datetime.now(UTC).isoformat(),
    )
    save_entry(cache, part, entry)
    return entry


async def settle_curated(
    parts: Sequence[LookupPart],
    downloader: CoverDownloader,
    cache: LookupCache,
    on_part: Callable[[LookupPart, CacheEntry], None],
) -> None:
    """Record curated absences in order and report each one."""
    for part in parts:
        on_part(part, await settle_no_identity(part, downloader, cache))


async def retry_missing_covers(cards: Sequence[PlannedCard], cache: LookupCache) -> None:
    """Retry image downloads for current completed matches without opening a lookup."""
    async with _cover_client() as client:
        downloader = _downloader(client)
        for part in (part for card in cards for part in card.lookup_parts):
            entry = cache.entries.get(part.key)
            if part.no_identity is not None:
                if (
                    entry is None
                    or not current_entry(part, cache)
                    or (entry.cover is None and part.cover_override is not None)
                    or cover_selection_outdated(part, cache, entry)
                ):
                    await settle_no_identity(part, downloader, cache)
            elif (
                entry is not None
                and current_entry(part, cache)
                and entry.status in {"matched", "cover_pending"}
                and entry.result is not None
                and not pending_sources(entry)
                and (entry.cover is None or cover_selection_outdated(part, cache, entry))
            ):
                await finish_cover(part, entry, downloader, cache)


def reconfirm_no_match(card_parts: Sequence[LookupPart], cache: LookupCache) -> int:
    """Re-run the confirmation over complete cached no-match entries.

    A release whose cached dossier matches under the current rules becomes
    cover-pending, so the next pass selects its cover without a new lookup.
    A lookup kept behind a withdrawn `no_identity` is confirmed the same way.
    """
    reconfirmed = 0
    changed = False
    for part in card_parts:
        entry = cache.entries.get(part.key)
        if (
            entry is None
            or part.no_identity is not None
            or entry.status != "no_match"
            or entry.result is None
            or pending_sources(entry)
            or not current_lookup(part, entry, cache)
        ):
            continue
        status, reason = match_result(part, result_from_json(entry.result))
        if status != "matched" and entry.no_identity is None:
            continue
        cache.entries[part.key] = replace(
            entry,
            status="cover_pending" if status == "matched" else status,
            reason=reason,
            updated_at=datetime.now(UTC).isoformat(),
            cover=None,
            cover_override=None,
            cover_failures=[],
            no_identity=None,
        )
        changed = True
        reconfirmed += status == "matched"
    if changed:
        cache.save()
    return reconfirmed


def pending_parts(
    cards: Sequence[PlannedCard],
    cache: LookupCache,
    retry_no_match: bool,
    batch: EnrichBatch | None,
) -> list[LookupPart]:
    """Reconfirm cached results and select the releases that still need work."""
    card_parts = [
        part
        for card in cards
        for part in card.lookup_parts
        if batch is None or part.key in batch.part_keys
    ]
    if batch is not None and batch.refresh:
        return card_parts
    reconfirmed = reconfirm_no_match(card_parts, cache)
    if reconfirmed:
        sys.stdout.write(f"Reconfirmed {reconfirmed} cached no-match releases\n")
    return [
        part
        for part in card_parts
        if not current_entry(part, cache)
        or not complete_entry(cache.entries[part.key])
        or cover_selection_outdated(part, cache, cache.entries[part.key])
        or (
            retry_no_match
            and part.no_identity is None
            and cache.entries[part.key].status == "no_match"
        )
    ]


def _entry_for_enrichment(
    part: LookupPart,
    cache: LookupCache,
    batch: EnrichBatch | None,
) -> CacheEntry | None:
    if not current_entry(part, cache):
        return None
    entry = cache.entries[part.key]
    if batch is not None and batch.refresh and not pending_sources(entry):
        ReleaseCheckpoints(cache, part, release_request(part)).clear()
        return None
    return entry


def _print_enrichment_result(part: LookupPart, entry: CacheEntry) -> None:
    sys.stdout.write(f"{part.key}: {entry.status}\n")
    sys.stdout.flush()


async def enrich(
    cards: Sequence[PlannedCard],
    cache: LookupCache,
    settings: Settings,
    *,
    retry_no_match: bool,
    batch: EnrichBatch | None = None,
) -> list[QueueItem]:
    """Process pending releases at most two at a time and return the unresolved pairs."""
    selected = pending_parts(cards, cache, retry_no_match, batch)
    on_part = batch.on_part if batch is not None else _print_enrichment_result
    curated = [part for part in selected if part.no_identity is not None]
    async with _cover_client() as client:
        await settle_curated(curated, _downloader(client), cache, on_part)
    pending = [part for part in selected if part.no_identity is None]
    if not pending:
        return []
    states = album_source_states(settings)
    unready = {name: states.get(name, "unavailable") for name in cache.sources}
    unready = {name: state for name, state in unready.items() if state != "ready"}
    if unready:
        details = ", ".join(f"{name} ({state})" for name, state in unready.items())
        if batch is not None:
            raise ImportFailureError(f"Archive source preflight failed: {details}")
        return [
            (part.key, name, unready.get(name, f"preflight blocked by {details}"))
            for part in pending
            for name in cache.sources
        ]

    async with (
        open_uyedig_lookup(settings, include=cache.sources) as lookup,
        _cover_client() as client,
    ):
        downloader = _downloader(client)
        work = iter(pending)

        async def run() -> None:
            for part in work:
                previous = _entry_for_enrichment(part, cache, batch)
                entry = await enrich_card(lookup, downloader, part, previous, cache)
                on_part(part, entry)

        async with asyncio.TaskGroup() as group:
            for _ in range(min(LOOKUP_CONCURRENCY, len(pending))):
                group.create_task(run())

    return [
        (part.key, name, reason)
        for part in pending
        for name, reason in pending_sources(cache.entries[part.key]).items()
    ]


def _cover_client() -> httpx.AsyncClient:
    """Name the importer to image hosts, as Wikimedia refuses the default client."""
    return httpx.AsyncClient(
        follow_redirects=True, timeout=30.0, headers={"User-Agent": USER_AGENT}
    )


def _downloader(client: httpx.AsyncClient) -> CoverDownloader:
    """Build the shared HTTP cover downloader for the import."""
    return HttpCoverDownloader(client, allow_octet_stream=True)


def current_entry(part: LookupPart, cache: LookupCache) -> bool:
    """Check whether the entry answers the part as the ledger describes it now."""
    entry = cache.entries.get(part.key)
    if entry is None or entry.no_identity != part.no_identity:
        return False
    if part.no_identity is not None:
        return entry.request == release_request(part)
    return current_lookup(part, entry, cache)


def current_lookup(part: LookupPart, entry: CacheEntry, cache: LookupCache) -> bool:
    """Check whether the lookup can be used with the current request and source set."""
    return (
        entry.request == release_request(part)
        and entry.source_outcomes.keys() == set(cache.sources)
        and (entry.lookup_version == version("uyedig") or reusable_legacy_lookup(entry))
    )


def reusable_legacy_lookup(entry: CacheEntry) -> bool:
    """Accept fully covered older dossiers, including those awaiting their cover."""
    return (
        entry.lookup_version in LEGACY_LOOKUP_VERSIONS
        and entry.status in {"matched", "no_match", "cover_pending"}
        and entry.result is not None
        and not pending_sources(entry)
    )


def complete_entry(entry: CacheEntry) -> bool:
    """Require a curated absence, or a complete lookup with a finished cover selection."""
    return entry.no_identity is not None or (
        entry.status in {"matched", "no_match"}
        and entry.result is not None
        and not pending_sources(entry)
    )


def cached_cover(cache: LookupCache, entry: CacheEntry) -> bytes | None:
    """Read verified cover bytes without contacting the source."""
    if entry.cover is None:
        return None
    checksum = entry.cover.get("sha256")
    path = cache.cover_path(checksum)
    try:
        data = path.read_bytes()
    except OSError as exc:
        raise ImportFailureError(f"Cached cover is missing: {path.name}") from exc
    if hashlib.sha256(data).hexdigest() != checksum:
        raise ImportFailureError(f"Cached cover has changed: {path.name}")
    return data


def validate_cached_cover(cache: LookupCache, entry: CacheEntry) -> None:
    """Verify that a local cover can be decoded."""
    data = cached_cover(cache, entry)
    if data is not None:
        image_dimensions(data)


def invalid_cached_cover(cache: LookupCache, entry: CacheEntry) -> bool:
    """Report a cover that needs to be downloaded again."""
    try:
        validate_cached_cover(cache, entry)
    except ImportFailureError, InvalidImageError:
        return True
    return False


def cover_selection_outdated(part: LookupPart, cache: LookupCache, entry: CacheEntry) -> bool:
    """Check if the current outcome needs its cover selection repeated."""
    return entry.selects_cover and (
        entry.cover_override != part.cover_override
        or skipped_curated_cover(entry)
        or invalid_cached_cover(cache, entry)
    )


def skipped_curated_cover(entry: CacheEntry) -> bool:
    """Find a regular cover selected while the curated one was only a fallback."""
    override = entry.cover_override
    return (
        override is not None
        and entry.cover is not None
        and "source_url" not in entry.cover
        and all(failure["url"] != _diagnostic_url(override.url) for failure in entry.cover_failures)
    )


def cache_ready(cards: Sequence[PlannedCard], cache: LookupCache) -> None:
    """Verify every selected release and its local cover before the first write."""
    parts = [part for card in cards for part in card.lookup_parts]
    missing = [part.key for part in parts if part.key not in cache.entries]
    if missing:
        raise ImportFailureError(f"Missing lookup entries: {', '.join(missing)}")
    stale = [part.key for part in parts if not current_entry(part, cache)]
    if stale:
        raise ImportFailureError(f"Stale lookup entries: {', '.join(stale)}")
    pending = [part.key for part in parts if not complete_entry(cache.entries[part.key])]
    if pending:
        raise ImportFailureError(f"Incomplete uyedig source coverage: {', '.join(pending)}")
    for part in parts:
        entry = cache.entries[part.key]
        if entry.selects_cover and (
            entry.cover_override != part.cover_override or skipped_curated_cover(entry)
        ):
            raise ImportFailureError(f"Stale cover selection for {part.key}")
        try:
            validate_cached_cover(cache, entry)
        except InvalidImageError as exc:
            raise ImportFailureError(f"Invalid cached cover for {part.key}: {exc}") from exc


def check_database(
    session: Session, cards: Sequence[PlannedCard], cache: LookupCache
) -> DryRunChecks:
    """Read the target database and report planned conflicts."""
    existing = set(session.scalars(select(ArchiveCard.release_key)))
    slugs = set(session.scalars(select(Review.slug)))
    conflicts: list[str] = []
    for card in cards:
        for post in card.texts:
            row = session.get(VkPost, post.vk_id)
            if row is not None and row.body != (post.body or EMPTY_DOC):
                conflicts.append(post.vk_id)
    new = [card for card in cards if card.release_key not in existing]
    parts = [part for card in cards for part in card.lookup_parts]
    return DryRunChecks(
        existing=sorted(existing),
        new=new,
        slug_suffixes=sum(1 for card in new if slug_base(card.artist, card.title) in slugs),
        post_conflicts=conflicts,
        missing_cache=[part.key for part in parts if part.key not in cache.entries],
        stale_cache=[
            part.key
            for part in parts
            if part.key in cache.entries and not current_entry(part, cache)
        ],
        incomplete_sources=[
            part.key
            for part in parts
            if (entry := cache.entries.get(part.key)) is not None and not complete_entry(entry)
        ],
        invalid_covers=[
            part.key
            for part in parts
            if (entry := cache.entries.get(part.key)) is not None
            and cover_selection_outdated(part, cache, entry)
        ],
    )


def print_dry_run(cards: Sequence[PlannedCard], checks: DryRunChecks) -> None:
    """Write the expected import counts and identify blocked bundle parts."""
    lines = [
        f"Selected releases: {len(cards)}",
        f"Already present: {len(cards) - len(checks.new)}",
        f"To create: {len(checks.new)}",
        f"Slug suffixes needed: {checks.slug_suffixes}",
        f"VK post conflicts: {len(checks.post_conflicts)}",
        f"Missing cache entries: {len(checks.missing_cache)}",
        f"Stale cache entries: {len(checks.stale_cache)}",
        f"Invalid cached covers: {len(checks.invalid_covers)}",
        f"Incomplete uyedig source coverage: {len(checks.incomplete_sources)}",
        f"Without text: {sum(1 for card in cards if card.body is None)}",
        f"Without date: {sum(1 for card in cards if card.published_at is None)}",
    ]
    bundle_keys = {part.key for card in cards if len(card.parts) > 1 for part in card.lookup_parts}
    for reason, keys in (
        ("Missing lookup", checks.missing_cache),
        ("Stale lookup", checks.stale_cache),
        ("Invalid cached cover", checks.invalid_covers),
        ("Incomplete uyedig source coverage", checks.incomplete_sources),
    ):
        lines.extend(f"{reason} — {key}" for key in keys if key in bundle_keys)
    sys.stdout.write("\n".join(lines) + "\n")


def stable_id(value: str) -> str:
    """Return a deterministic UUID for a release card or cover."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"uyebar-archive:{value}"))


def sync_source_posts(session: Session, card: PlannedCard, review_id: str, now: datetime) -> None:
    """Insert missing source posts, guard authorial bodies, and re-link the card."""
    linked = {post.vk_id for post in card.texts}
    for row in session.scalars(
        select(ArchiveCardPost).where(ArchiveCardPost.review_id == review_id)
    ):
        if row.vk_id not in linked:
            session.delete(row)
    for post in card.texts:
        body = post.body or EMPTY_DOC
        existing = session.get(VkPost, post.vk_id)
        if existing is None:
            session.add(
                VkPost(
                    vk_id=post.vk_id,
                    post_url=post.url,
                    published_at=post.published_at,
                    signature=post.signature,
                    body=body,
                    created_at=now,
                )
            )
            session.flush()
        elif existing.body != body:
            raise ImportFailureError(f"VK post {post.vk_id} already has different text")
        if session.get(ArchiveCardPost, (review_id, post.vk_id)) is None:
            session.add(ArchiveCardPost(review_id=review_id, vk_id=post.vk_id))
    session.flush()


def replace_dossier(
    session: Session, review_id: str, result: LookupResult | None, now: datetime
) -> None:
    """Drop the stored dossier and write the fresh one when the lookup matched."""
    row = session.get(Dossier, review_id)
    if row is not None:
        session.delete(row)
        session.flush()
    if result is not None:
        session.add(
            Dossier(
                review_id=review_id,
                payload=result.dossier_json,
                uyedig_version=result.uyedig_version,
                tag_suggestions=[suggestion_to_json(item) for item in rank_tags(result.tags)],
                generated_at=now,
            )
        )
        session.flush()


def apply_card_data(  # noqa: PLR0913 - one persisted value per argument
    session: Session,
    card: PlannedCard,
    entry: CacheEntry | None,
    *,
    review_id: str,
    slug: str,
    now: datetime,
) -> Review:
    """Write the review, archive card, source posts, and singleton dossier."""
    matched = entry is not None and entry.status == "matched"
    result = (
        result_from_json(entry.result)
        if matched and entry is not None and entry.result is not None
        else None
    )
    tech, auto = build_tech(card, result)
    review = Review(
        id=review_id,
        slug=slug,
        artist_query=card.artist,
        album_query=card.title,
        status="archive",
        post_mode="text",
        body=None,
        tech=tech_to_json(tech),
        tech_auto=tech_to_json(auto),
        cover_id=None,
        year_query=card.year,
        label_query=card.label,
        lookup_status="done" if entry is None or matched else "failed",
        lookup_error=entry.reason if entry is not None and not matched else None,
        created_at=now,
        updated_at=now,
    )
    session.add(review)
    session.flush()
    session.add(
        ArchiveCard(
            review_id=review_id,
            release_key=card.release_key,
            published_at=card.published_at,
            date_source=card.date_source,
            date_reason=card.date_reason,
            source_playlists=list(card.source_playlists),
            primary_post_id=card.primary_post_id,
            created_at=now,
            updated_at=now,
        )
    )
    session.flush()
    sync_source_posts(session, card, review_id, now)
    replace_dossier(session, review_id, result, now)
    return review


@contextmanager
def import_lock(session: Session) -> Iterator[None]:
    """Hold an advisory lock on a dedicated connection through every transaction of a run."""
    engine = session.get_bind()
    if not isinstance(engine, Engine):
        raise ImportFailureError("Import requires an engine-backed database session")
    with engine.connect() as lock:
        if not lock.scalar(text("SELECT pg_try_advisory_lock(:key)"), {"key": IMPORT_LOCK}):
            raise ImportFailureError("Another archive import holds the import lock")
        try:
            yield
        finally:
            lock.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": IMPORT_LOCK})


async def apply(  # noqa: PLR0913 - the shared import context plus store and mode flags
    session: Session,
    cards: Sequence[PlannedCard],
    cache: LookupCache,
    paths: Paths,
    *,
    store: FileCoverStore | None = None,
    update_existing: bool = False,
) -> tuple[list[str], list[str]]:
    """Create new cards and optionally rewrite existing ones under the import lock."""
    with import_lock(session):
        existing = set(session.scalars(select(ArchiveCard.release_key)))
        taken = set(session.scalars(select(Review.slug)))
        session.commit()
        new = [card for card in cards if card.release_key not in existing]
        update = [card for card in cards if card.release_key in existing]
        cache_ready(cards, cache)
        cover_store = store or FileCoverStore(paths.covers)
        created = await apply_new(session, new, cache, cover_store, taken)
        updated = await apply_update(session, update, cache, cover_store) if update_existing else []
        return created, updated


async def apply_new(
    session: Session,
    cards: Sequence[PlannedCard],
    cache: LookupCache,
    store: FileCoverStore,
    taken: set[str],
) -> list[str]:
    """Write each new release and track only files owned by the import."""
    created: list[str] = []
    for card in cards:
        slug = unique_slug(slug_base(card.artist, card.title), taken)
        taken.add(slug)
        if len(card.parts) > 1:
            await apply_bundle(session, card, cache, store, slug)
            created.append(card.release_key)
            continue
        entry = cache.entries[card.release_key]
        data = cached_cover(cache, entry)
        review_id = stable_id(f"{card.release_key}:review")
        cover_id = stable_id(f"{card.release_key}:cover")
        prepared: dict[str, object] = {"review_id": review_id, "cover_id": cover_id}
        directory = store.root / review_id
        if directory.exists():
            if cache.prepared.get(card.release_key) != prepared:
                raise ImportFailureError(f"Unowned cover directory for {card.release_key}")
            await store.delete(review_id, cover_id)
        cache.prepared[card.release_key] = prepared
        cache.save()
        try:
            await apply_one(session, card, entry, store, data, review_id, cover_id, slug)
        except BaseException:
            await store.delete(review_id, cover_id)
            raise
        cache.prepared.pop(card.release_key, None)
        cache.committed.add(card.release_key)
        cache.save()
        created.append(card.release_key)
    return created


async def apply_one(  # noqa: PLR0913, PLR0917 - one persisted value per argument
    session: Session,
    card: PlannedCard,
    entry: CacheEntry,
    store: FileCoverStore,
    data: bytes | None,
    review_id: str,
    cover_id: str,
    slug: str,
) -> None:
    """Write one card and store its cover before committing."""
    with session.begin():
        review = apply_card_data(
            session, card, entry, review_id=review_id, slug=slug, now=datetime.now(UTC)
        )
        cover = await store_archive_cover(store, entry, data, review_id, cover_id)
        if cover is not None:
            session.add(cover)
            session.flush()
            review.cover_id = cover.id


async def store_archive_cover(
    store: FileCoverStore, entry: CacheEntry, data: bytes | None, review_id: str, cover_id: str
) -> Cover | None:
    """Store the cached winner through the normal cover pipeline."""
    if entry.cover is None or data is None or not entry.selects_cover:
        return None
    stored = await store.save(review_id, cover_id, data)
    return Cover(
        id=cover_id,
        review_id=review_id,
        origin="uyedig",
        source=str(entry.cover.get("source", "uyedig"))[:64],
        public_url=str(entry.cover["url"]),
        path=stored.path,
        thumbnail_path=stored.thumbnail_path,
        width=stored.width,
        height=stored.height,
        position=0,
        source_format=stored.source_format,
        created_at=datetime.now(UTC),
    )


async def prepare_bundle_covers(
    cache: LookupCache, store: FileCoverStore, review_id: str, cover_ids: Mapping[str, str]
) -> None:
    """Checkpoint ownership of the bundle cover files before saving them."""
    prepared: dict[str, dict[str, object]] = {
        key: {"review_id": review_id, "cover_id": cover_id} for key, cover_id in cover_ids.items()
    }
    directory = store.root / review_id
    if directory.exists():
        owned = {
            file
            for key, cover_id in cover_ids.items()
            if cache.prepared.get(key) == prepared[key]
            for file in (f"{cover_id}.jpg", f"{cover_id}_thumb.jpg")
        }
        if any(path.name not in owned for path in directory.iterdir()):
            raise ImportFailureError(f"Unowned cover directory for review {review_id}")
        for key, cover_id in cover_ids.items():
            if cache.prepared.get(key) == prepared[key]:
                await store.delete(review_id, cover_id)
    cache.prepared.update(prepared)
    cache.save()


async def apply_bundle(
    session: Session, card: PlannedCard, cache: LookupCache, store: FileCoverStore, slug: str
) -> None:
    """Write a bundle transaction and recover only cover files owned by its checkpoint."""
    review_id = stable_id(f"{card.release_key}:review")
    parts = card.lookup_parts
    cover_ids = {part.key: stable_id(f"{part.key}:cover") for part in parts}
    await prepare_bundle_covers(cache, store, review_id, cover_ids)
    try:
        with session.begin():
            review = apply_card_data(
                session, card, None, review_id=review_id, slug=slug, now=datetime.now(UTC)
            )
            for index, part in enumerate(parts, start=1):
                entry = cache.entries[part.key]
                cover = await store_archive_cover(
                    store, entry, cached_cover(cache, entry), review_id, cover_ids[part.key]
                )
                if cover is not None:
                    cover.position = index - 1
                    session.add(cover)
                    session.flush()
                    if index == 1:
                        review.cover_id = cover.id
                result = (
                    result_from_json(entry.result)
                    if entry.status == "matched" and entry.result is not None
                    else None
                )
                session.add(
                    ArchiveReleasePart(
                        id=stable_id(part.key),
                        review_id=review_id,
                        part_index=index,
                        artist=part.artist,
                        title=part.title,
                        year=part.year,
                        label=part.label,
                        dossier=result.dossier_json if result is not None else None,
                        uyedig_version=entry.lookup_version,
                        cover_id=cover.id if cover is not None else None,
                    )
                )
    except BaseException:
        for cover_id in cover_ids.values():
            await store.delete(review_id, cover_id)
        raise
    for part in parts:
        cache.prepared.pop(part.key)
    cache.committed.add(card.release_key)
    cache.save()


def load_imported(session: Session, card: PlannedCard) -> tuple[Review, ArchiveCard]:
    """Load the imported review and card rows of an already present release."""
    archive_card = session.scalars(
        select(ArchiveCard).where(ArchiveCard.release_key == card.release_key)
    ).one()
    review = session.scalars(select(Review).where(Review.id == archive_card.review_id)).one()
    return review, archive_card


def rewrite_review(
    review: Review, card: PlannedCard, entry: CacheEntry | None, now: datetime
) -> LookupResult | None:
    """Reset the import-owned review fields from the current cache entry."""
    matched = entry is not None and entry.status == "matched"
    result = (
        result_from_json(entry.result)
        if matched and entry is not None and entry.result is not None
        else None
    )
    tech, auto = build_tech(card, result)
    review.artist_query = card.artist
    review.album_query = card.title
    review.year_query = card.year
    review.label_query = card.label
    review.tech = tech_to_json(tech)
    review.tech_auto = tech_to_json(auto)
    review.lookup_status = "done" if entry is None or matched else "failed"
    review.lookup_error = entry.reason if entry is not None and not matched else None
    review.updated_at = now
    return result


def rewrite_archive_card(archive_card: ArchiveCard, card: PlannedCard, now: datetime) -> None:
    """Reset the historical card metadata from the ledger."""
    archive_card.published_at = card.published_at
    archive_card.date_source = card.date_source
    archive_card.date_reason = card.date_reason
    archive_card.source_playlists = list(card.source_playlists)
    archive_card.primary_post_id = card.primary_post_id
    archive_card.updated_at = now


def upsert_cover_row(session: Session, cover: Cover) -> None:
    """Insert or refresh the stored row of a deterministic cover id."""
    row = session.get(Cover, cover.id)
    if row is None:
        session.add(cover)
        session.flush()
        return
    row.origin = cover.origin
    row.source = cover.source
    row.public_url = cover.public_url
    row.path = cover.path
    row.thumbnail_path = cover.thumbnail_path
    row.width = cover.width
    row.height = cover.height
    row.position = cover.position
    row.source_format = cover.source_format
    row.created_at = cover.created_at
    session.flush()


async def drop_stale_covers(
    session: Session, store: FileCoverStore, review_id: str, keep: Collection[str]
) -> None:
    """Remove stored covers of the review that the fresh import no longer selects."""
    rows = session.scalars(select(Cover).where(Cover.review_id == review_id)).all()
    for row in rows:
        if row.id in keep:
            continue
        await store.delete(review_id, row.id)
        session.delete(row)
    session.flush()


async def update_one(
    session: Session, card: PlannedCard, cache: LookupCache, store: FileCoverStore
) -> None:
    """Rewrite one imported release from the current cache in a single transaction."""
    entry = cache.entries[card.release_key]
    data = cached_cover(cache, entry)
    review_id = stable_id(f"{card.release_key}:review")
    cover_id = stable_id(f"{card.release_key}:cover")
    cache.prepared[card.release_key] = {"review_id": review_id, "cover_id": cover_id}
    cache.save()
    written: list[str] = []
    try:
        with session.begin():
            review, archive_card = load_imported(session, card)
            now = datetime.now(UTC)
            result = rewrite_review(review, card, entry, now)
            rewrite_archive_card(archive_card, card, now)
            sync_source_posts(session, card, review.id, now)
            replace_dossier(session, review.id, result, now)
            cover = await store_archive_cover(store, entry, data, review.id, cover_id)
            if cover is not None:
                upsert_cover_row(session, cover)
                written.append(cover.id)
            review.cover_id = cover.id if cover is not None else None
            await drop_stale_covers(
                session, store, review.id, {cover_id} if cover is not None else set()
            )
    except BaseException:
        for written_id in written:
            await store.delete(review_id, written_id)
        raise
    cache.prepared.pop(card.release_key, None)
    cache.committed.add(card.release_key)
    cache.save()


async def update_bundle(
    session: Session, card: PlannedCard, cache: LookupCache, store: FileCoverStore
) -> None:
    """Rewrite an imported bundle and its parts from the current cache."""
    review_id = stable_id(f"{card.release_key}:review")
    parts = card.lookup_parts
    cover_ids = {part.key: stable_id(f"{part.key}:cover") for part in parts}
    cache.prepared.update(
        {key: {"review_id": review_id, "cover_id": cover_id} for key, cover_id in cover_ids.items()}
    )
    cache.save()
    written: list[str] = []
    try:
        with session.begin():
            review, archive_card = load_imported(session, card)
            now = datetime.now(UTC)
            rewrite_review(review, card, None, now)
            rewrite_archive_card(archive_card, card, now)
            sync_source_posts(session, card, review.id, now)
            replace_dossier(session, review.id, None, now)
            for row in session.scalars(
                select(ArchiveReleasePart).where(ArchiveReleasePart.review_id == review.id)
            ):
                session.delete(row)
            session.flush()
            keep: set[str] = set()
            for index, part in enumerate(parts, start=1):
                entry = cache.entries[part.key]
                cover = await store_archive_cover(
                    store, entry, cached_cover(cache, entry), review.id, cover_ids[part.key]
                )
                if cover is not None:
                    cover.position = index - 1
                    upsert_cover_row(session, cover)
                    written.append(cover.id)
                    keep.add(cover.id)
                if index == 1:
                    review.cover_id = cover.id if cover is not None else None
                result = (
                    result_from_json(entry.result)
                    if entry.status == "matched" and entry.result is not None
                    else None
                )
                session.add(
                    ArchiveReleasePart(
                        id=stable_id(part.key),
                        review_id=review_id,
                        part_index=index,
                        artist=part.artist,
                        title=part.title,
                        year=part.year,
                        label=part.label,
                        dossier=result.dossier_json if result is not None else None,
                        uyedig_version=entry.lookup_version,
                        cover_id=cover.id if cover is not None else None,
                    )
                )
            await drop_stale_covers(session, store, review.id, keep)
    except BaseException:
        for written_id in written:
            await store.delete(review_id, written_id)
        raise
    for part in parts:
        cache.prepared.pop(part.key, None)
    cache.committed.add(card.release_key)
    cache.save()


async def apply_update(
    session: Session, cards: Sequence[PlannedCard], cache: LookupCache, store: FileCoverStore
) -> list[str]:
    """Rewrite already imported releases from the current cache."""
    updated: list[str] = []
    for card in cards:
        if len(card.parts) > 1:
            await update_bundle(session, card, cache, store)
        else:
            await update_one(session, card, cache, store)
        updated.append(card.release_key)
    return updated


def removable_cards(
    session: Session, keys: Sequence[str], cards: Sequence[PlannedCard]
) -> dict[str, str]:
    """Map the present release keys to their review ids, or refuse the whole request."""
    planned = sorted({card.release_key for card in cards}.intersection(keys))
    if planned:
        raise ImportFailureError(f"Release keys are still in the ledger: {', '.join(planned)}")
    rows = session.execute(
        select(ArchiveCard.release_key, Review.id, Review.status)
        .join(Review, Review.id == ArchiveCard.review_id)
        .where(ArchiveCard.release_key.in_(keys))
        .order_by(ArchiveCard.release_key)
    ).all()
    session.commit()
    foreign = [key for key, _, status in rows if status != "archive"]
    if foreign:
        raise ImportFailureError(f"Not archive cards: {', '.join(foreign)}")
    return {key: review_id for key, review_id, _ in rows}


async def remove_cards(
    session: Session, keys: Sequence[str], cards: Sequence[PlannedCard], store: FileCoverStore
) -> dict[str, str]:
    """Delete archive cards that left the ledger, one transaction per card."""
    with import_lock(session):
        found = removable_cards(session, keys, cards)
        for review_id in found.values():
            with session.begin():
                # The foreign keys cascade to everything the card owns; source posts stay.
                session.execute(
                    delete(Review)
                    .where(Review.id == review_id, Review.status == "archive")
                    .returning(Review.id)
                ).one()
            await store.delete_review(review_id)
    return found


def write_covers_csv(paths: Paths, cards: Sequence[PlannedCard], cache: LookupCache) -> Path:
    """Write one row per selected release with its cover URL, size, or absence reason."""
    target = paths.report.with_suffix(".covers.csv")
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(
            [
                "release_key",
                "lookup_status",
                "cover_status",
                "url",
                "source",
                "width",
                "height",
                "reason",
                "source_page",
            ]
        )
        for part in (part for card in cards for part in card.lookup_parts):
            entry = cache.entries.get(part.key)
            if entry is None:
                writer.writerow([part.key, "missing", "missing", "", "", "", "", "no lookup", ""])
                continue
            if entry.cover is not None:
                writer.writerow(
                    [
                        part.key,
                        entry.status,
                        "stored",
                        entry.cover.get("url", ""),
                        entry.cover.get("source", ""),
                        entry.cover.get("width", ""),
                        entry.cover.get("height", ""),
                        "",
                        entry.cover.get("source_url", ""),
                    ]
                )
                continue
            if entry.status == "matched" or entry.cover_failures:
                reason = (
                    "all front cover candidates failed"
                    if entry.cover_failures
                    else "no front cover candidates"
                )
            else:
                reason = entry.reason or "no confirmed uyedig match"
            writer.writerow([part.key, entry.status, "missing", "", "", "", "", reason, ""])
    return target


def lookup_conflict_reason(part: LookupPart, entry: CacheEntry) -> str | None:
    """Report the current confirmation reason for a cached lookup result."""
    if (
        entry.status == "no_match"
        and entry.result is not None
        and entry.request == release_request(part)
    ):
        status, reason = match_result(part, result_from_json(entry.result))
        if status == "matched":
            return "cached dossier can be reconfirmed"
        return reason
    return entry.reason


def report(
    paths: Paths,
    cache: LookupCache,
    cards: Sequence[PlannedCard],
    created: Sequence[str],
    updated: Sequence[str] = (),
) -> None:
    """Write the import report and its per-release cover table."""
    selected_entries = {
        part.key: cache.entries[part.key]
        for card in cards
        for part in card.lookup_parts
        if part.key in cache.entries
    }
    absent = {
        key: entry.no_identity
        for key, entry in selected_entries.items()
        if entry.no_identity is not None
    }
    matched = sum(1 for entry in selected_entries.values() if entry.status == "matched")
    no_match = sum(1 for entry in selected_entries.values() if entry.status == "no_match") - len(
        absent
    )
    failed = sum(1 for entry in selected_entries.values() if entry.status == "failed")
    no_cover = sum(1 for entry in selected_entries.values() if entry.cover is None)
    date_notes = [
        (key, entry.reason)
        for key, entry in selected_entries.items()
        if entry.status == "matched" and entry.reason
    ]
    conflicts = {
        part.key: lookup_conflict_reason(part, entry)
        for card in cards
        for part in card.lookup_parts
        if (entry := selected_entries.get(part.key)) is not None
        and entry.status != "matched"
        and part.key not in absent
    }
    lines = [
        "# UYEBAR archive import report",
        "",
        f"Cards selected: {len(cards)}",
        f"Cards created: {len(created)}",
        f"Cards updated: {len(updated)}",
        f"Lookups matched: {matched}",
        f"Lookups without a match: {no_match}",
        f"Curated absences: {len(absent)}",
        f"Lookups failed: {failed}",
        f"Entries without a cover: {no_cover}",
        f"Cards without a valid date: {sum(1 for card in cards if card.published_at is None)}",
        f"Cards without text: {sum(1 for card in cards if card.body is None)}",
        "",
        "## Created",
        "",
        *[f"- `{key}`" for key in created],
        "",
        "## Updated",
        "",
        *[f"- `{key}`" for key in updated],
        "",
        "## Matched with a date difference",
        "",
        *[f"- `{key}`: {reason}" for key, reason in sorted(date_notes)],
        "",
        "## Cover table",
        "",
        f"Every selected release is listed in `{write_covers_csv(paths, cards, cache).name}`"
        " with its source URL, source, original dimensions, or the reason it has no cover.",
        "",
        "## Cover candidate failures",
        "",
        *[
            f"- `{key}` — {failure['source']} `{failure['url']}` — {failure['reason']}"
            for key, entry in sorted(selected_entries.items())
            for failure in entry.cover_failures
        ],
        "",
        "## Curated absences",
        "",
        *[f"- `{key}`: {reason}" for key, reason in sorted(absent.items())],
        "",
        "## Lookup conflicts",
        "",
        *[f"- `{key}`: {reason}" for key, reason in sorted(conflicts.items()) if reason],
        "",
    ]
    paths.report.parent.mkdir(parents=True, exist_ok=True)
    paths.report.write_text("\n".join(lines))


def parse_args(argv: Sequence[str] | None) -> argparse.Namespace:
    """Parse the CLI arguments."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--posts", type=Path, required=True)
    parser.add_argument("--playlists", type=Path, required=True)
    parser.add_argument("--ledger", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--covers-dir", type=Path)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--database-url")
    parser.add_argument("--release-key", action="append")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--retry-failed", action="store_true")
    parser.add_argument("--retry-no-match", action="store_true")
    parser.add_argument(
        "--retry-missing-covers",
        action="store_true",
        help="repeat cover selection from confirmed cached releases",
    )
    parser.add_argument(
        "--refresh", action="store_true", help="repeat lookup for selected releases"
    )
    parser.add_argument("--update-existing", action="store_true")
    parser.add_argument(
        "--remove-release-key",
        action="append",
        metavar="KEY",
        help="delete an archive card that is no longer in the ledger; writes only with --apply",
    )
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--dry-run", action="store_true")
    modes.add_argument("--enrich", action="store_true")
    modes.add_argument("--apply", action="store_true")
    return parser.parse_args(argv)


def paths_from(args: argparse.Namespace) -> Paths:
    """Resolve explicit paths and local defaults."""
    base = args.cache.parent
    return Paths(
        posts=args.posts,
        playlists=args.playlists,
        ledger=args.ledger,
        cache=args.cache,
        covers=args.covers_dir or base / "covers",
        report=args.report or base / "import-report.md",
    )


@contextmanager
def cache_lock(path: Path) -> Iterator[None]:
    """Serialize mutating CLI runs that share a lookup cache."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.with_suffix(f"{path.suffix}.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise ImportFailureError(
                f"Another archive run holds the cache lock for {path}"
            ) from exc
        yield


async def main_async(argv: Sequence[str] | None = None) -> int:
    """Run the selected import mode."""
    args = parse_args(argv)
    if args.update_existing and not args.apply:
        raise ImportFailureError("--update-existing requires --apply")
    if args.refresh and (not args.enrich or not args.release_key):
        raise ImportFailureError("--refresh requires --enrich and at least one --release-key")
    if args.retry_missing_covers and (
        not args.enrich or args.refresh or args.retry_no_match or args.retry_failed
    ):
        raise ImportFailureError("--retry-missing-covers requires --enrich without lookup retries")
    if args.remove_release_key and (
        args.enrich
        or args.update_existing
        or args.release_key
        or args.limit is not None
        or args.retry_failed
        or args.retry_no_match
    ):
        raise ImportFailureError("--remove-release-key accepts only --dry-run or --apply")
    paths = paths_from(args)
    ledger = json.loads(paths.ledger.read_text())
    cards = select_cards(validate_ledger(ledger, paths), args.release_key, args.limit)
    with cache_lock(paths.cache) if args.enrich or args.apply else nullcontext():
        return await run_mode(args, paths, cards, LookupCache(paths.cache))


async def run_removal(
    args: argparse.Namespace, paths: Paths, session: Session, cards: Sequence[PlannedCard]
) -> int:
    """Delete the requested cards, or print the plan of a dry run."""
    keys = sorted(set(args.remove_release_key))
    if args.apply:
        removed = await remove_cards(session, keys, cards, FileCoverStore(paths.covers))
    else:
        removed = removable_cards(session, keys, cards)
    action = "Removed" if args.apply else "To remove"
    for key in keys:
        state = f"{action} (review {removed[key]})" if key in removed else "Already absent"
        sys.stdout.write(f"{state}: {key}\n")
    return 0


async def run_mode(
    args: argparse.Namespace, paths: Paths, cards: Sequence[PlannedCard], cache: LookupCache
) -> int:
    """Run enrichment or a database-backed mode with the loaded cache."""
    if args.retry_missing_covers:
        await retry_missing_covers(cards, cache)
        report(paths, cache, cards, [])
        return 0
    if args.enrich:
        batch = None
        if args.refresh:
            keys = frozenset(part.key for card in cards for part in card.lookup_parts)
            batch = EnrichBatch(keys, _print_enrichment_result, refresh=True)
        queue = await enrich(
            cards,
            cache,
            load_settings(),
            retry_no_match=args.retry_no_match,
            batch=batch,
        )
        report(paths, cache, cards, [])
        pending_keys = {key for key, _, _ in queue}
        incomplete = sum(
            any(part.key in pending_keys for part in card.lookup_parts) for card in cards
        )
        sys.stdout.write(f"Completed releases: {len(cards) - incomplete}/{len(cards)}\n")
        sys.stdout.write(f"Pending release-source pairs: {len(queue)}\n")
        for key, name, reason in queue:
            sys.stdout.write(f"{key} — {name}: {reason}\n")
        return 2 if queue else 0
    session = open_session(database_url(args.database_url))
    try:
        if args.remove_release_key:
            return await run_removal(args, paths, session, cards)
        if args.apply:
            created, updated = await apply(
                session, cards, cache, paths, update_existing=args.update_existing
            )
            report(paths, cache, cards, created, updated)
            sys.stdout.write(f"Created {len(created)} archive cards\n")
            sys.stdout.write(f"Updated {len(updated)} archive cards\n")
            return 0
        checks = check_database(session, cards, cache)
        print_dry_run(cards, checks)
        return 0
    finally:
        session.close()


def main(argv: Sequence[str] | None = None) -> int:
    """Run the CLI and turn expected failures into exit code 2."""
    try:
        return asyncio.run(main_async(argv))
    except ImportFailureError as error:
        sys.stderr.write(f"{error}\n")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
