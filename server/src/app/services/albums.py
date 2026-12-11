import asyncio
import contextvars
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import ClassVar, Final, Literal, Protocol, final
from urllib.parse import urlsplit

import structlog

from app.services.clock import Clock
from app.services.errors import InvalidInputError, NotFoundError, ServiceError, UnavailableError

type AlbumSource = Literal["spotify", "bandcamp"]

SPOTIFY_HOST: Final[str] = "open.spotify.com"
SPOTIFY_PATH: Final[re.Pattern[str]] = re.compile(
    r"(?:/intl-[a-z]{2,3}(?:-[a-z]{2})?)?/album/([0-9A-Za-z]{22})/?", re.IGNORECASE
)

# One label before the domain: the subdomain of an artist or a record label.
BANDCAMP_HOST: Final[re.Pattern[str]] = re.compile(r"[a-z0-9][a-z0-9-]*\.bandcamp\.com")
BANDCAMP_PATH: Final[re.Pattern[str]] = re.compile(r"(/album/[\w%-]+)/?", re.ASCII)

STREAM_HOST: Final[re.Pattern[str]] = re.compile(r"(?:[a-z0-9-]+\.)+bcbits\.com")

# A stored track list older than this is served once more and refreshed in the background.
CACHE_MAX_AGE: Final[timedelta] = timedelta(days=30)


@final
class UnsupportedAlbumUrlError(InvalidInputError):
    """The URL is not a Spotify or Bandcamp album page."""

    problem_type: ClassVar[str | None] = "unsupported-album-url"

    def __init__(self) -> None:
        super().__init__("Expected a https://open.spotify.com or https://*.bandcamp.com album link")


@final
class SpotifyNotConfiguredError(UnavailableError):
    """No Spotify client ID and secret are set."""

    problem_type: ClassVar[str | None] = "spotify-not-configured"

    def __init__(self) -> None:
        super().__init__(
            "Spotify is not configured: set UYEPRESS_DEADWAX__SPOTIFY_CLIENT_ID"
            " and UYEPRESS_DEADWAX__SPOTIFY_CLIENT_SECRET"
        )


@final
class AlbumNotFoundError(NotFoundError):
    """The service has no such album."""

    problem_type: ClassVar[str | None] = "album-not-found"

    def __init__(self) -> None:
        super().__init__("Album not found")


@final
class TrackNotPlayableError(NotFoundError):
    """The album has no such track, or the track has no stream."""

    problem_type: ClassVar[str | None] = "track-not-playable"

    def __init__(self) -> None:
        super().__init__("The track has no stream")


@final
class AlbumServiceError(ServiceError):
    """Spotify or Bandcamp is unreachable, refuses the request, or answers unexpectedly."""

    problem_type: ClassVar[str | None] = "album-service-unavailable"


@final
@dataclass(frozen=True, slots=True)
class Track:
    """One track of an album."""

    id: str

    # Number in the whole album, from 1, across discs.
    position: int

    title: str
    duration_seconds: float
    playable: bool

    # Spotify URI; Bandcamp tracks have none.
    uri: str | None = None

    # Names joined by commas; Bandcamp gives them only where they differ from the album artist.
    artist: str | None = None


@final
@dataclass(frozen=True, slots=True)
class AlbumTracks:
    """An album of a streaming service with its tracks in order."""

    service: AlbumSource

    # Canonical album page, without query or locale.
    url: str

    # Spotify URI; Bandcamp albums have none.
    uri: str | None

    tracks: tuple[Track, ...]


@final
@dataclass(frozen=True, slots=True)
class AlbumLink:
    """A validated album URL."""

    service: AlbumSource
    url: str

    # Spotify album ID; None on Bandcamp.
    id: str | None = None


@final
@dataclass(frozen=True, slots=True)
class CachedTracks:
    """A stored complete track list and when it was fetched."""

    tracks: tuple[Track, ...]
    fetched_at: datetime


class AlbumCache(Protocol):
    """Keep complete track lists between runs, by canonical album URL."""

    async def get(self, url: str) -> CachedTracks | None:
        """Return the stored entry; a missing or unreadable one is None."""
        ...

    async def put(self, url: str, entry: CachedTracks) -> None:
        """Store or replace the entry."""
        ...

    async def delete(self, url: str) -> None:
        """Remove the entry, if any."""
        ...


class SpotifyAlbums(Protocol):
    """Read albums from Spotify."""

    async def tracks(self, album_id: str) -> tuple[Track, ...]:
        """List the tracks, or raise `AlbumNotFoundError` or `AlbumServiceError`."""
        ...


class BandcampAlbums(Protocol):
    """Read albums from Bandcamp."""

    async def tracks(self, url: str) -> tuple[Track, ...]:
        """List the tracks, or raise `AlbumNotFoundError` or `AlbumServiceError`."""
        ...

    async def stream_url(self, url: str, track_id: str, *, refresh: bool = False) -> str:
        """Return a usable stream URL, or raise `TrackNotPlayableError`; `refresh` reloads it."""
        ...


def split_https_url(url: str) -> tuple[str, str] | None:
    """Return host and path of an https URL without userinfo or a custom port."""
    # urlsplit silently drops tabs and newlines.
    if any(char.isspace() or not char.isprintable() for char in url):
        return None
    try:
        parts = urlsplit(url)
        host, port = parts.hostname, parts.port
    except ValueError:
        return None
    if parts.scheme != "https" or host is None or "@" in parts.netloc or port not in (None, 443):
        return None
    return host, parts.path


def parse_album_url(url: str) -> AlbumLink:
    """Recognize an album URL, or raise `UnsupportedAlbumUrlError`."""
    split = split_https_url(url)
    if split is None:
        raise UnsupportedAlbumUrlError
    host, path = split
    if host == SPOTIFY_HOST and (match := SPOTIFY_PATH.fullmatch(path)):
        return AlbumLink("spotify", f"https://{host}/album/{match[1]}", match[1])
    if BANDCAMP_HOST.fullmatch(host) and (match := BANDCAMP_PATH.fullmatch(path)):
        return AlbumLink("bandcamp", f"https://{host}{match[1]}")
    raise UnsupportedAlbumUrlError


def is_stream_url(url: str) -> bool:
    """Whether a URL points at Bandcamp's audio hosts over https."""
    split = split_https_url(url)
    return split is not None and STREAM_HOST.fullmatch(split[0]) is not None


def is_complete(tracks: tuple[Track, ...]) -> bool:
    """Whether an album has tracks and all of them can be played."""
    return bool(tracks) and all(track.playable for track in tracks)


@final
class AlbumService:
    """Use cases of the album player."""

    def __init__(
        self,
        *,
        spotify: SpotifyAlbums | None,
        bandcamp: BandcampAlbums,
        cache: AlbumCache,
        clock: Clock,
    ) -> None:
        self._spotify = spotify
        self._bandcamp = bandcamp
        self._cache = cache
        self._clock = clock
        self._flights: dict[str, asyncio.Task[tuple[Track, ...]]] = {}

    async def tracks(self, url: str, *, refresh: bool = False) -> AlbumTracks:
        """List the tracks of an album page, from the cache while it is young enough."""
        link = parse_album_url(url)
        if not refresh and (entry := await self._stored(link.url)) is not None:
            if self._clock.now() - entry.fetched_at >= CACHE_MAX_AGE and self._can_fetch(link):
                self._flight(link)
            return self._album(link, entry.tracks)
        if not self._can_fetch(link):
            raise SpotifyNotConfiguredError
        return self._album(link, await asyncio.shield(self._flight(link)))

    async def stream_url(self, url: str, track_id: str, *, refresh: bool = False) -> str:
        """Return a stream URL of a Bandcamp track; `refresh` skips the remembered one."""
        link = parse_album_url(url)
        if link.service != "bandcamp":
            raise UnsupportedAlbumUrlError
        return await self._bandcamp.stream_url(link.url, track_id, refresh=refresh)

    async def aclose(self) -> None:
        """Cancel the running fetches and wait for them."""
        flights = list(self._flights.values())
        for flight in flights:
            flight.cancel()
        await asyncio.gather(*flights, return_exceptions=True)

    def _can_fetch(self, link: AlbumLink) -> bool:
        return link.id is None or self._spotify is not None

    @staticmethod
    def _album(link: AlbumLink, tracks: tuple[Track, ...]) -> AlbumTracks:
        if link.id is None:
            return AlbumTracks("bandcamp", link.url, None, tracks)
        return AlbumTracks("spotify", link.url, f"spotify:album:{link.id}", tracks)

    def _flight(self, link: AlbumLink) -> asyncio.Task[tuple[Track, ...]]:
        """Return the running fetch of an album, starting one if there is none."""
        flight = self._flights.get(link.url)
        if flight is None:
            # A fresh context keeps the first caller's request ID out of the fetch's logs.
            flight = asyncio.create_task(
                self._fetch(link),
                name=f"album-{link.service}",
                context=contextvars.Context(),
            )
            self._flights[link.url] = flight
            flight.add_done_callback(lambda done: self._landed(link, done))
        return flight

    def _landed(self, link: AlbumLink, flight: asyncio.Task[tuple[Track, ...]]) -> None:
        if self._flights.get(link.url) is flight:
            del self._flights[link.url]
        if flight.cancelled():
            return
        error = flight.exception()
        if isinstance(error, ServiceError):
            structlog.get_logger().warning(
                "album_fetch_failed", service=link.service, error=str(error)
            )
        elif error is not None:
            structlog.get_logger().error(
                "album_fetch_crashed", service=link.service, exc_info=error
            )

    async def _fetch(self, link: AlbumLink) -> tuple[Track, ...]:
        try:
            if link.id is None:
                tracks = await self._bandcamp.tracks(link.url)
            elif self._spotify is None:
                raise SpotifyNotConfiguredError
            else:
                tracks = await self._spotify.tracks(link.id)
        except AlbumNotFoundError:
            await self._forget(link.url)
            raise
        if is_complete(tracks):
            await self._store(link.url, CachedTracks(tracks, self._clock.now()))
        else:
            await self._forget(link.url)
        return tracks

    async def _stored(self, url: str) -> CachedTracks | None:
        try:
            entry = await self._cache.get(url)
        except Exception:
            logger = structlog.get_logger()
            logger.exception("album_cache_failed", action="get")
            return None
        return entry if entry is not None and is_complete(entry.tracks) else None

    async def _store(self, url: str, entry: CachedTracks) -> None:
        try:
            await self._cache.put(url, entry)
        except Exception:
            logger = structlog.get_logger()
            logger.exception("album_cache_failed", action="put")

    async def _forget(self, url: str) -> None:
        try:
            await self._cache.delete(url)
        except Exception:
            logger = structlog.get_logger()
            logger.exception("album_cache_failed", action="delete")
