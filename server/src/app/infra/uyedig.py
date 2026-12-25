from collections.abc import AsyncIterator, Callable, Collection, Iterable
from contextlib import asynccontextmanager
from importlib.metadata import version
from typing import Final, NotRequired, TypedDict, final

import httpx
from uyedig import (
    AdapterCheckpoint,
    AlbumQuery,
    Artwork,
    ArtworkKind,
    CacheSettings,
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
    Uyedig,
    describe_sources,
    parse_query,
)

from app.config import Settings
from app.services.lookup import CoverCandidate, LinkCandidate, LookupResult, TagCandidate

DISTRIBUTION: Final[str] = "uyedig"

# Album adapters shared by review lookups and the archive importer, in the uyedig
# registry order. Pinned explicitly so a uyedig upgrade never adds adapters on its own.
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


class AlbumLookupRequest(TypedDict):
    """The effective album lookup inputs."""

    artist: str
    album: str
    year: int | None
    label: str | None
    url: NotRequired[str]
    catalog_number: NotRequired[str]


def lookup_config(settings: Settings) -> LookupConfig:
    """Configure uyedig from the application settings."""
    credentials = settings.uyedig
    options: dict[str, dict[str, object]] = {
        "lastfm": {"api_key": credentials.lastfm_api_key},
        "discogs": {"token": credentials.discogs_token},
        "genius": {"token": credentials.genius_token},
        "soundcloud": {"client_id": credentials.soundcloud_client_id},
        "spotify": {
            "client_id": settings.spotify.client_id,
            "client_secret": settings.spotify.client_secret,
        },
        "youtube": {"api_key": credentials.youtube_api_key},
    }
    if credentials.proxy_url is not None:
        for name in credentials.proxy_sources:
            options.setdefault(name, {})["proxy"] = credentials.proxy_url
    return LookupConfig(
        # The remote timeout caps TRAWL's scrape deadline (two seconds below it), so it
        # must follow the adapter timeout. Direct requests keep uyedig's own, shorter
        # limit: a site that never answers must leave time for TRAWL.
        http=HttpSettings.model_validate(
            {
                "browser_backend": credentials.browser_backend,
                "trawl_url": credentials.trawl_url,
                "remote_timeout": credentials.adapter_timeout,
            }
        ),
        cache=CacheSettings(path=settings.uyedig_cache_path),
        adapter_timeout=credentials.adapter_timeout,
        concurrency=credentials.concurrency,
        default_sources=ALBUM_LOOKUP_SOURCES,
        sources=PerSourceSettings.model_validate(options),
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
    """Map a uyedig tag."""
    return TagCandidate(
        name=tag.name,
        kind=tag.kind.value,
        weight=tag.weight,
        source_count=source_count(tag.sources),
    )


def link_candidate(link: Link) -> LinkCandidate:
    """Map a uyedig link."""
    return LinkCandidate(
        service=link.service,
        url=link.url,
        target=link.target.value,
        source_count=source_count(link.sources),
    )


def cover_candidates(artwork: Iterable[Artwork]) -> tuple[CoverCandidate, ...]:
    """Map the album's front covers, keeping uyedig's order and dropping repeated URLs."""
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
            source=", ".join(names) or "uyedig",
            thumbnail_url=item.thumbnail_url,
        )
    return tuple(candidates.values())


def to_lookup_result(dossier: Dossier, uyedig_version: str) -> LookupResult:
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
        uyedig_version=uyedig_version,
    )


@final
class UyedigLookup:
    """Reference lookups through one open uyedig client; implements `ReferenceLookup`."""

    def __init__(
        self,
        client: Uyedig,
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
        """Look the album up in the configured uyedig sources; the hints only rank matches."""
        return await self._lookup(
            artist,
            album,
            year=year,
            label=label,
            min_size=self._artwork_min_size,
        )

    async def lookup_archive(
        self,
        query: AlbumLookupRequest,
        *,
        resume: Collection[AdapterCheckpoint] = (),
        on_checkpoint: Callable[[AdapterCheckpoint], None] | None = None,
    ) -> tuple[LookupResult, frozenset[str]]:
        """Return the full-size lookup with evidence from fresh and replayed adapter results."""
        completed = {entry.source for entry in resume if entry.outcome != "failed"}

        def capture(entry: AdapterCheckpoint) -> None:
            completed.add(entry.source)
            if on_checkpoint is not None:
                on_checkpoint(entry)

        request = album_request(query, min_size=None)
        dossier = await self._client.lookup(
            request, include=self._include, resume=resume, on_checkpoint=capture
        )
        result = to_lookup_result(dossier, self._version)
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
        request = album_request(
            {"artist": artist, "album": album, "year": year, "label": label}, min_size=min_size
        )
        dossier = await self._client.lookup(request, include=self._include)
        return to_lookup_result(dossier, self._version)


def album_request(query: AlbumLookupRequest, *, min_size: int | None) -> Request:
    """Request all facets of an album."""
    url = query.get("url")
    return Request(
        query=AlbumQuery(
            artist=query["artist"],
            title=query["album"],
            year=query["year"],
            label=query["label"],
            url=url,
            ids=parse_query(url, EntityKind.ALBUM).ids if url else {},
            catalog_number=query.get("catalog_number"),
        ),
        artwork_min_size=min_size,
    )


@asynccontextmanager
async def open_uyedig_lookup(
    settings: Settings,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
    include: Collection[str] | None = None,
) -> AsyncIterator[UyedigLookup]:
    """Open the uyedig client and its response cache for one application lifespan."""
    async with Uyedig(lookup_config(settings), transport=transport) as client:
        yield UyedigLookup(client, include=include, artwork_min_size=settings.covers.min_size)
