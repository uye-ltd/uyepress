import asyncio
import json
import time
from collections import OrderedDict
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Final, final, override
from urllib.parse import parse_qs, urljoin, urlsplit

import httpx
from pydantic import BaseModel, ValidationError

from app.config.settings import DeadwaxSettings
from app.infra.http import BodyTooLargeError, read_body
from app.services.albums import (
    AlbumNotFoundError,
    AlbumServiceError,
    Track,
    TrackNotPlayableError,
    UnsupportedAlbumUrlError,
    is_stream_url,
    parse_album_url,
    split_https_url,
)

MAX_PAGE_BYTES: Final[int] = 4 * 1024 * 1024
MAX_REDIRECTS: Final[int] = 5
TIMEOUT: Final[httpx.Timeout] = httpx.Timeout(10.0)

# Limit of one whole exchange, which httpx timeouts do not bound.
DEADLINE: Final[float] = 20.0

USER_AGENT: Final[str] = "uyepress/0.1 (album player)"

AUTH_URL: Final[str] = "https://accounts.spotify.com/api/token"
API_URL: Final[str] = "https://api.spotify.com/v1"
PAGE_SIZE: Final[int] = 50
MAX_PAGES: Final[int] = 40

# A token is renewed this many seconds before it expires.
TOKEN_MARGIN: Final[float] = 60.0

# Stream URLs carry `ts`, the Unix time they stop working, always 24 hours after the page load.
# A remembered URL is dropped this many seconds before then.
STREAM_MARGIN: Final[float] = 600.0

# Lifetime of a stream URL without a usable `ts`.
STREAM_FALLBACK: Final[float] = 300.0

# A `ts` further ahead than this is not believed.
STREAM_MAX_LIFETIME: Final[float] = 2 * 86400.0

# Albums whose stream URLs are remembered.
STREAM_ALBUMS: Final[int] = 64


async def send(client: httpx.AsyncClient, request: httpx.Request) -> httpx.Response:
    """Send one request without following redirects and read its body within the limits."""
    host = request.url.host
    try:
        async with asyncio.timeout(DEADLINE):
            response = await client.send(request, stream=True, follow_redirects=False)
            try:
                body = await read_body(response, MAX_PAGE_BYTES)
            finally:
                await response.aclose()
    except BodyTooLargeError as exc:
        raise AlbumServiceError(f"The answer of {host} is {exc}") from None
    except (httpx.HTTPError, TimeoutError) as exc:
        raise AlbumServiceError(f"{host} is unavailable: {type(exc).__name__}") from None

    # The body is already decoded, so `content-encoding` must not be kept.
    headers = [item for item in response.headers.raw if item[0].lower() == b"location"]
    return httpx.Response(response.status_code, headers=headers, content=body, request=request)


class _Token(BaseModel):
    access_token: str
    expires_in: float


class _SpotifyArtist(BaseModel):
    name: str


class _SpotifyTrack(BaseModel):
    id: str
    uri: str
    name: str
    duration_ms: int
    artists: tuple[_SpotifyArtist, ...] = ()
    is_playable: bool | None = None
    restrictions: object = None


class _SpotifyPage(BaseModel):
    items: list[_SpotifyTrack]
    next: str | None


class _SpotifyFailure(BaseModel):
    class Detail(BaseModel):
        message: str

    error: Detail


def spotify_error(response: httpx.Response) -> AlbumServiceError:
    """Describe an unexpected Spotify answer with its own message, if it has one."""
    try:
        reason = _SpotifyFailure.model_validate_json(response.content).error.message[:200]
    except ValidationError:
        reason = "no reason given"
    return AlbumServiceError(f"Spotify answered {response.status_code}: {reason}")


@final
class SpotifyClient:
    """Spotify Web API with client credentials; implements `SpotifyAlbums`."""

    def __init__(
        self,
        client: httpx.AsyncClient,
        credentials: httpx.BasicAuth,
        *,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._client = client
        self._credentials = credentials
        self._clock = clock
        self._lock = asyncio.Lock()
        self._token: str | None = None
        self._token_until = 0.0

    async def tracks(self, album_id: str) -> tuple[Track, ...]:
        """List the tracks of every page."""
        found: list[_SpotifyTrack] = []
        for page_number in range(MAX_PAGES):
            page = await self._page(album_id, page_number * PAGE_SIZE)
            found += page.items
            # Offsets are counted here; `next` is never requested.
            if page.next is None or not page.items:
                break
        return tuple(
            Track(
                id=track.id,
                position=position,
                title=track.name,
                duration_seconds=track.duration_ms / 1000,
                playable=track.is_playable is not False and not track.restrictions,
                uri=track.uri,
                artist=", ".join(artist.name for artist in track.artists) or None,
            )
            for position, track in enumerate(found, start=1)
        )

    async def _page(self, album_id: str, offset: int) -> _SpotifyPage:
        response = await self._get(album_id, offset)
        if response.status_code == httpx.codes.UNAUTHORIZED:
            self._token = None
            response = await self._get(album_id, offset)
        # Spotify answers 400 to an ID that cannot exist.
        if response.status_code in (httpx.codes.NOT_FOUND, httpx.codes.BAD_REQUEST):
            raise AlbumNotFoundError
        if response.status_code != httpx.codes.OK:
            raise spotify_error(response)
        try:
            return _SpotifyPage.model_validate_json(response.content)
        except ValidationError:
            raise AlbumServiceError("Spotify sent an unexpected answer") from None

    async def _get(self, album_id: str, offset: int) -> httpx.Response:
        token = await self._access_token()
        request = self._client.build_request(
            "GET",
            f"{API_URL}/albums/{album_id}/tracks",
            params={"limit": PAGE_SIZE, "offset": offset},
            headers={"Authorization": f"Bearer {token}"},
        )
        return await send(self._client, request)

    async def _access_token(self) -> str:
        async with self._lock:
            if self._token is not None and self._clock() < self._token_until:
                return self._token
            request = self._client.build_request(
                "POST",
                AUTH_URL,
                data={"grant_type": "client_credentials"},
            )
            # `send` takes no auth, so the header is added here.
            request = next(self._credentials.sync_auth_flow(request))
            response = await send(self._client, request)
            if response.status_code != httpx.codes.OK:
                raise AlbumServiceError(
                    f"Spotify refused the client credentials ({response.status_code})"
                )
            try:
                token = _Token.model_validate_json(response.content)
            except ValidationError:
                raise AlbumServiceError("Spotify sent an unexpected answer") from None
            self._token = token.access_token
            self._token_until = self._clock() + token.expires_in - TOKEN_MARGIN
            return self._token


class _BandcampTrack(BaseModel):
    id: int | str | None = None
    title: str | None = None
    artist: str | None = None
    duration: float | None = None
    file: object = None

    @property
    def stream(self) -> str | None:
        """The audio URL, if the track has one on a Bandcamp host."""
        url = self.file.get("mp3-128") if isinstance(self.file, dict) else None
        return url if isinstance(url, str) and is_stream_url(url) else None


class _BandcampAlbum(BaseModel):
    trackinfo: list[_BandcampTrack]


class _TralbumParser(HTMLParser):
    """Finds the `data-tralbum` JSON of a Bandcamp page."""

    def __init__(self) -> None:
        super().__init__()
        self.tralbum: str | None = None

    @override
    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "script":
            self.tralbum = self.tralbum or dict(attrs).get("data-tralbum")


def parse_bandcamp(page: bytes) -> list[tuple[Track, str | None]]:
    """Read tracks with their stream URLs from an album page."""
    parser = _TralbumParser()
    parser.feed(page.decode("utf-8", errors="replace"))
    try:
        album = _BandcampAlbum.model_validate(json.loads(parser.tralbum or ""))
    except ValueError, RecursionError:
        raise AlbumServiceError("The Bandcamp page has no track data") from None
    return [
        (
            Track(
                # Unreleased tracks may have no ID.
                id=str(track.id) if track.id is not None else f"track-{position}",
                position=position,
                title=track.title or "Untitled",
                duration_seconds=track.duration or 0.0,
                playable=track.stream is not None,
                artist=track.artist or None,
            ),
            track.stream,
        )
        for position, track in enumerate(album.trackinfo, start=1)
    ]


def stream_expiry(url: str, now: float) -> float:
    """Return the time up to which a remembered stream URL may be used."""
    try:
        values = parse_qs(urlsplit(url).query).get("ts", [])
        stops = float(values[0]) if values else 0.0
    except ValueError:
        stops = 0.0
    if now < stops <= now + STREAM_MAX_LIFETIME:
        return stops - STREAM_MARGIN
    return now + STREAM_FALLBACK


@final
@dataclass(frozen=True, slots=True)
class _Streams:
    """The stream URLs of one loaded album page; kept in memory only."""

    urls: dict[str, str]
    expires: float


@final
class BandcampClient:
    """Public Bandcamp album pages; implements `BandcampAlbums`."""

    def __init__(
        self,
        client: httpx.AsyncClient,
        *,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._client = client
        self._clock = clock
        self._streams: OrderedDict[str, _Streams] = OrderedDict()

    async def tracks(self, url: str) -> tuple[Track, ...]:
        """List the tracks of an album page."""
        return tuple(track for track, _ in await self._load(url))

    async def stream_url(self, url: str, track_id: str, *, refresh: bool = False) -> str:
        """Return the remembered stream URL of a track, or read it from a freshly loaded page."""
        if not refresh:
            streams = self._streams.get(url)
            if streams is not None and self._clock() < streams.expires and track_id in streams.urls:
                self._streams.move_to_end(url)
                return streams.urls[track_id]
        for track, stream in await self._load(url):
            if track.id == track_id and stream is not None:
                return stream
        raise TrackNotPlayableError

    def _remember(self, url: str, page: list[tuple[Track, str | None]]) -> None:
        now = self._clock()
        urls = {track.id: stream for track, stream in page if stream is not None}
        expires = min((stream_expiry(stream, now) for stream in urls.values()), default=now)
        self._streams[url] = _Streams(urls, expires)
        self._streams.move_to_end(url)
        while len(self._streams) > STREAM_ALBUMS:
            self._streams.popitem(last=False)

    async def _load(self, url: str) -> list[tuple[Track, str | None]]:
        target = url
        for _ in range(MAX_REDIRECTS + 1):
            response = await send(self._client, self._client.build_request("GET", target))
            if not response.has_redirect_location:
                page = self._parse(response)
                self._remember(url, page)
                return page
            target = self._redirect(target, response.headers["location"])
        raise AlbumServiceError("Bandcamp redirects too many times")

    @staticmethod
    def _redirect(url: str, location: str) -> str:
        """Check a redirect target as strictly as the URL the author gave."""
        try:
            target = urljoin(url, location)
        except ValueError:
            raise UnsupportedAlbumUrlError from None
        split = split_https_url(target)

        # A deleted artist redirects to Bandcamp's sign-up page.
        if split is not None and split[0] == "bandcamp.com":
            raise AlbumNotFoundError
        link = parse_album_url(target)
        if link.service != "bandcamp":
            raise UnsupportedAlbumUrlError
        return link.url

    @staticmethod
    def _parse(response: httpx.Response) -> list[tuple[Track, str | None]]:
        if response.status_code in (httpx.codes.NOT_FOUND, httpx.codes.GONE):
            raise AlbumNotFoundError
        if response.status_code != httpx.codes.OK:
            raise AlbumServiceError(f"Bandcamp answered {response.status_code}")
        return parse_bandcamp(response.content)


@asynccontextmanager
async def open_album_sources(
    settings: DeadwaxSettings,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> AsyncIterator[tuple[SpotifyClient | None, BandcampClient]]:
    """Open the shared HTTP client; Spotify is None without a client ID and secret."""
    client_id = settings.public_spotify_client_id
    secret = settings.spotify_client_secret
    secret_value = secret.get_secret_value().strip() if secret is not None else ""
    async with httpx.AsyncClient(
        timeout=TIMEOUT,
        headers={"User-Agent": USER_AGENT},
        transport=transport,
    ) as client:
        spotify = (
            SpotifyClient(client, httpx.BasicAuth(client_id, secret_value))
            if client_id is not None and secret_value
            else None
        )
        yield spotify, BandcampClient(client)
