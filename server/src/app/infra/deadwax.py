import logging
from collections.abc import AsyncIterator, Collection, Iterable
from contextlib import asynccontextmanager
from contextvars import ContextVar
from importlib.metadata import version
from typing import Final, final, override

import httpx
from deadwax import (
    TRACE_ATTRIBUTE,
    AlbumQuery,
    Artwork,
    ArtworkKind,
    CacheSettings,
    Deadwax,
    Dossier,
    EntityKind,
    HttpSettings,
    Link,
    LookupConfig,
    PerSourceSettings,
    Provenance,
    RecordIdentity,
    Request,
    Scope,
    Tag,
    TraceEvent,
    describe_sources,
)

from app.config import Settings
from app.services.lookup import CoverCandidate, LinkCandidate, LookupResult, TagCandidate

DISTRIBUTION: Final[str] = "deadwax"

# Album adapters shared by review lookups and the archive importer, in the deadwax
# registry order. Pinned explicitly so a deadwax upgrade never adds adapters on its own.
ALBUM_LOOKUP_SOURCES: Final[tuple[str, ...]] = (
    "spotify",
    "odesli",
    "itunes",
    "deezer",
    "discogs",
    "bandcamp",
    "wikipedia",
    "kexp",
    "soundcloud",
    "beatport",
    "hardwax",
    "soundohm",
    "juno",
    "forcedexposure",
    "bleep",
    "boomkat",
    "norman",
    "allmusic",
    "albumoftheyear",
    "pitchfork",
    "quietus",
    "ra",
)

# Artwork scopes that depict the album itself, not its artist or label.
ALBUM_SCOPES: Final[frozenset[Scope]] = frozenset({Scope.RELEASE, Scope.RELEASE_GROUP})

_archive_sources: ContextVar[set[str] | None] = ContextVar("archive_sources", default=None)


@final
class _ArchiveTrace(logging.Handler):
    @override
    def emit(self, record: logging.LogRecord) -> None:
        completed = _archive_sources.get()
        if completed is None or record.msg != TraceEvent.ADAPTER_END:
            return
        fields = getattr(record, TRACE_ATTRIBUTE, None)
        if isinstance(fields, dict) and isinstance(source := fields.get("source"), str):
            completed.add(source)


def lookup_config(settings: Settings) -> LookupConfig:
    """Configure deadwax from the application settings."""
    credentials = settings.deadwax
    sources = PerSourceSettings.model_validate(
        {
            "lastfm": {"api_key": credentials.lastfm_api_key},
            "discogs": {"token": credentials.discogs_token},
            "genius": {"token": credentials.genius_token},
            "soundcloud": {"client_id": credentials.soundcloud_client_id},
            "spotify": {
                "client_id": settings.spotify.client_id,
                "client_secret": settings.spotify.client_secret,
            },
            "youtube": {"api_key": credentials.youtube_api_key},
        },
    )
    return LookupConfig(
        # The per-request timeout also caps TRAWL's scrape deadline (two seconds
        # below it), so it must follow the adapter timeout instead of deadwax's
        # 15-second default, or a longer adapter timeout never reaches TRAWL.
        http=HttpSettings.model_validate(
            {
                "browser_backend": credentials.browser_backend,
                "trawl_url": credentials.trawl_url,
                "timeout": credentials.adapter_timeout,
            }
        ),
        cache=CacheSettings(path=settings.deadwax_cache_path),
        adapter_timeout=credentials.adapter_timeout,
        concurrency=credentials.concurrency,
        default_sources=ALBUM_LOOKUP_SOURCES,
        sources=sources,
    )


def source_count(sources: Iterable[Provenance]) -> int:
    """Count the distinct adapters behind a fact."""
    return len({provenance.source for provenance in sources})


def album_source_states(settings: Settings) -> dict[str, str]:
    """List the current state of every adapter that supports albums."""
    return {
        source.source: source.status.state.value
        for source in describe_sources(lookup_config(settings))
        if EntityKind.ALBUM in source.kinds
    }


def tag_candidate(tag: Tag) -> TagCandidate:
    """Map a deadwax tag."""
    return TagCandidate(
        name=tag.name,
        kind=tag.kind.value,
        weight=tag.weight,
        source_count=source_count(tag.sources),
    )


def link_candidate(link: Link) -> LinkCandidate:
    """Map a deadwax link."""
    return LinkCandidate(
        service=link.service,
        url=link.url,
        target=link.target.value,
        source_count=source_count(link.sources),
    )


def cover_candidates(artwork: Iterable[Artwork]) -> tuple[CoverCandidate, ...]:
    """Map the album's front covers, keeping deadwax's order and dropping repeated URLs."""
    candidates: dict[str, CoverCandidate] = {}
    for item in artwork:
        if item.kind is not ArtworkKind.FRONT or item.scope not in ALBUM_SCOPES:
            continue
        if item.url in candidates:
            continue
        names = dict.fromkeys(provenance.source for provenance in item.sources)
        candidates[item.url] = CoverCandidate(
            url=item.url,
            width=item.width,
            height=item.height,
            source=", ".join(names) or "deadwax",
            thumbnail_url=item.thumbnail_url,
        )
    return tuple(candidates.values())


def to_lookup_result(dossier: Dossier, deadwax_version: str) -> LookupResult:
    """Map a dossier to the facts the tech part needs, keeping the whole dossier as JSON."""
    identity = dossier.identity
    record = identity if isinstance(identity, RecordIdentity) else RecordIdentity()
    return LookupResult(
        artist=record.artist.value if record.artist is not None else None,
        title=record.title.value if record.title is not None else None,
        date=record.date.value if record.date is not None else None,
        labels=tuple(label.name for label in record.labels),
        # Tags of a radio episode or DJ set describe that context, not the album.
        tags=tuple(tag_candidate(tag) for tag in dossier.tags if tag.context_url is None),
        links=tuple(link_candidate(link) for link in dossier.links),
        cover_candidates=cover_candidates(dossier.artwork),
        dossier_json=dossier.model_dump(mode="json"),
        deadwax_version=deadwax_version,
    )


@final
class DeadwaxLookup:
    """Reference lookups through one open deadwax client; implements `ReferenceLookup`."""

    def __init__(
        self,
        client: Deadwax,
        *,
        include: Collection[str] | None = None,
        artwork_min_size: int | None = None,
    ) -> None:
        self._client = client
        self._artwork_min_size = artwork_min_size
        self._include = include
        self._version = version(DISTRIBUTION)

    async def lookup(
        self,
        artist: str,
        album: str,
        *,
        year: int | None = None,
        label: str | None = None,
    ) -> LookupResult:
        """Look the album up in the configured deadwax sources; the hints only rank matches."""
        return await self._lookup(
            artist,
            album,
            year=year,
            label=label,
            min_size=self._artwork_min_size,
        )

    async def lookup_archive(
        self,
        artist: str,
        album: str,
        *,
        year: int | None = None,
        label: str | None = None,
    ) -> tuple[LookupResult, frozenset[str]]:
        """Return the full-size lookup and adapters that emitted a completion event."""
        completed: set[str] = set()
        token = _archive_sources.set(completed)
        try:
            result = await self._lookup(artist, album, year=year, label=label, min_size=None)
        finally:
            _archive_sources.reset(token)
        return result, frozenset(completed)

    async def _lookup(
        self,
        artist: str,
        album: str,
        *,
        year: int | None,
        label: str | None,
        min_size: int | None,
    ) -> LookupResult:
        # Unset facets mean every facet, artwork included.
        request = Request(
            query=AlbumQuery(artist=artist, title=album, year=year, label=label),
            artwork_min_size=min_size,
        )
        dossier = await self._client.lookup(request, include=self._include)
        return to_lookup_result(dossier, self._version)


@asynccontextmanager
async def open_deadwax_lookup(
    settings: Settings,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
    include: Collection[str] | None = None,
) -> AsyncIterator[DeadwaxLookup]:
    """Open the deadwax client and its response cache for one application lifespan."""
    async with Deadwax(lookup_config(settings), transport=transport) as client:
        yield DeadwaxLookup(client, include=include, artwork_min_size=settings.covers.min_size)


@asynccontextmanager
async def open_archive_lookup(
    settings: Settings,
    *,
    include: Collection[str],
    transport: httpx.AsyncBaseTransport | None = None,
) -> AsyncIterator[DeadwaxLookup]:
    """Capture v0.8.0 adapter completion events for this archive run."""
    # Deadwax emits completion events through this standard-library logger.
    logger = logging.getLogger("deadwax.core.orchestrator")  # noqa: TID251
    level = logger.level
    handler = _ArchiveTrace()
    logger.addHandler(handler)
    logger.setLevel(logging.DEBUG)
    try:
        async with open_deadwax_lookup(settings, transport=transport, include=include) as lookup:
            yield lookup
    finally:
        logger.removeHandler(handler)
        logger.setLevel(level)
