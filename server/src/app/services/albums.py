import re
from dataclasses import dataclass
from typing import ClassVar, Final, Literal, Protocol, final
from urllib.parse import urlsplit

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

    async def stream_url(self, url: str, track_id: str) -> str:
        """Return a fresh stream URL, or raise `TrackNotPlayableError`."""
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


@final
class AlbumService:
    """Use cases of the album player."""

    def __init__(self, *, spotify: SpotifyAlbums | None, bandcamp: BandcampAlbums) -> None:
        self._spotify = spotify
        self._bandcamp = bandcamp

    async def tracks(self, url: str) -> AlbumTracks:
        """List the tracks of an album page."""
        link = parse_album_url(url)
        if link.id is None:
            return AlbumTracks("bandcamp", link.url, None, await self._bandcamp.tracks(link.url))
        if self._spotify is None:
            raise SpotifyNotConfiguredError
        tracks = await self._spotify.tracks(link.id)
        return AlbumTracks("spotify", link.url, f"spotify:album:{link.id}", tracks)

    async def stream_url(self, url: str, track_id: str) -> str:
        """Return a fresh stream URL of a Bandcamp track."""
        link = parse_album_url(url)
        if link.service != "bandcamp":
            raise UnsupportedAlbumUrlError
        return await self._bandcamp.stream_url(link.url, track_id)
