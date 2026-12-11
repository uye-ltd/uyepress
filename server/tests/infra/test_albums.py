import asyncio
import html
import json
from collections.abc import AsyncIterator, Callable
from typing import Final

import httpx
import pytest
from pydantic import SecretStr

from app.config.settings import DeadwaxSettings
from app.infra import albums
from app.infra.albums import BandcampClient, SpotifyClient, open_album_sources
from app.services.albums import (
    AlbumNotFoundError,
    AlbumServiceError,
    Track,
    TrackNotPlayableError,
    UnsupportedAlbumUrlError,
)

type Handler = Callable[[httpx.Request], httpx.Response]

ID: Final[str] = "4aawyAB9vmqN3uQ7FjRGTy"
URL: Final[str] = "https://c418.bandcamp.com/album/minecraft"
STREAM: Final[str] = "https://t4.bcbits.com/stream/abc?token=1"


def http(handler: Handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def page(*tracks: object) -> httpx.Response:
    tralbum = html.escape(json.dumps({"trackinfo": tracks}))
    text = f'<html><script src="x"></script><script data-tralbum="{tralbum}"></script></html>'
    return httpx.Response(200, text=text)


def bandcamp(handler: Handler) -> BandcampClient:
    return BandcampClient(http(handler))


def redirect(location: str) -> httpx.Response:
    return httpx.Response(302, headers={"location": location})


KEY: Final[dict[str, object]] = {
    "id": 11,
    "title": "Key & Door",
    "duration": 65.0,
    "file": {"mp3-128": STREAM},
}


async def test_bandcamp_lists_tracks() -> None:
    foreign = {"id": 13, "title": "C", "file": {"mp3-128": "https://evil.com/x"}}
    client = bandcamp(lambda _: page(KEY, {"id": 12, "title": "B", "file": None}, foreign, {}))

    assert await client.tracks(URL) == (
        Track("11", 1, "Key & Door", 65.0, playable=True),
        Track("12", 2, "B", 0.0, playable=False),
        Track("13", 3, "C", 0.0, playable=False),
        Track("track-4", 4, "Untitled", 0.0, playable=False),
    )


@pytest.mark.parametrize(
    ("artist", "expected"),
    [("Time Cow", "Time Cow"), ("", None), (None, None)],
)
async def test_bandcamp_reads_track_artists(artist: str | None, expected: str | None) -> None:
    client = bandcamp(lambda _: page({**KEY, "artist": artist, "title": "Time Cow - Key"}))

    (track,) = await client.tracks(URL)

    assert (track.artist, track.title) == (expected, "Time Cow - Key")


async def test_bandcamp_resolves_playable_streams_only() -> None:
    client = bandcamp(lambda _: page(KEY, {"id": 12, "file": {"mp3-128": "http://t4.bcbits.com/"}}))

    assert await client.stream_url(URL, "11") == STREAM
    for track_id in ("12", "99"):
        with pytest.raises(TrackNotPlayableError):
            await client.stream_url(URL, track_id)


async def test_bandcamp_follows_redirects_to_albums() -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return redirect("/album/new?x=1") if len(seen) == 1 else page(KEY)

    assert len(await bandcamp(handler).tracks(URL)) == 1
    assert seen == [URL, "https://c418.bandcamp.com/album/new"]


@pytest.mark.parametrize(
    ("location", "error"),
    [
        ("https://evil.com/album/x", UnsupportedAlbumUrlError),
        ("https://c418.bandcamp.com.evil.com/album/x", UnsupportedAlbumUrlError),
        ("http://c418.bandcamp.com/album/x", UnsupportedAlbumUrlError),
        ("https://127.0.0.1/album/x", UnsupportedAlbumUrlError),
        ("https://c418.bandcamp.com:81/album/x", UnsupportedAlbumUrlError),
        (f"https://open.spotify.com/album/{ID}", UnsupportedAlbumUrlError),
        ("https://[::1", AlbumServiceError),
        ("https://bandcamp.com/signup?new_domain=c418", AlbumNotFoundError),
        (URL, AlbumServiceError),
    ],
)
async def test_bandcamp_checks_redirects(location: str, error: type[Exception]) -> None:
    hosts: set[str] = set()

    def handler(request: httpx.Request) -> httpx.Response:
        hosts.add(request.url.host)
        return redirect(location)

    with pytest.raises(error):
        await bandcamp(handler).tracks(URL)
    assert hosts == {"c418.bandcamp.com"}


def test_malformed_redirect_targets_are_rejected() -> None:
    with pytest.raises(UnsupportedAlbumUrlError):
        BandcampClient._redirect(URL, "https://[::1")


@pytest.mark.parametrize(
    ("response", "error"),
    [
        (httpx.Response(404), AlbumNotFoundError),
        (httpx.Response(410), AlbumNotFoundError),
        (httpx.Response(503), AlbumServiceError),
        (httpx.Response(200, text="<html>challenge</html>"), AlbumServiceError),
        (httpx.Response(200, text='<script data-tralbum="{">'), AlbumServiceError),
        (httpx.Response(200, text='<script data-tralbum="{}">'), AlbumServiceError),
    ],
)
async def test_bandcamp_reports_bad_answers(
    response: httpx.Response, error: type[Exception]
) -> None:
    with pytest.raises(error):
        await bandcamp(lambda _: response).tracks(URL)


@pytest.mark.parametrize("declared", [True, False])
async def test_caps_the_answer_size(monkeypatch: pytest.MonkeyPatch, declared: bool) -> None:
    monkeypatch.setattr(albums, "MAX_PAGE_BYTES", 10)

    async def chunks() -> AsyncIterator[bytes]:
        yield b"x" * 11

    headers = {"content-length": "11"} if declared else {}
    response = httpx.Response(200, content=chunks(), headers=headers)

    with pytest.raises(AlbumServiceError, match="larger than 10"):
        await bandcamp(lambda _: response).tracks(URL)


async def test_network_failures_become_service_errors() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("slow", request=request)

    with pytest.raises(AlbumServiceError, match="ConnectTimeout"):
        await bandcamp(handler).tracks(URL)


async def test_bounds_the_whole_exchange(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(albums, "DEADLINE", 0.01)

    async def chunks() -> AsyncIterator[bytes]:
        await asyncio.Event().wait()
        yield b""

    response = httpx.Response(200, content=chunks())

    with pytest.raises(AlbumServiceError, match="TimeoutError"):
        await bandcamp(lambda _: response).tracks(URL)


class SpotifyApi:
    """Answers token and album track requests."""

    def __init__(self, total: int = 2) -> None:
        self.total = total
        self.tokens = 0
        self.offsets: list[int] = []
        self.hosts: set[str] = set()
        self.expired: set[str] = set()
        self.item: dict[str, object] = {}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.hosts.add(request.url.host)
        if request.url.path == "/api/token":
            assert request.headers["authorization"].startswith("Basic ")
            assert request.content == b"grant_type=client_credentials"
            self.tokens += 1
            return httpx.Response(
                200, json={"access_token": f"token{self.tokens}", "expires_in": 3600}
            )
        if request.headers["authorization"].removeprefix("Bearer ") in self.expired:
            return httpx.Response(401)
        assert request.url.path == f"/v1/albums/{ID}/tracks"
        offset = int(request.url.params["offset"])
        self.offsets.append(offset)
        end = min(offset + 50, self.total)
        items = [
            {
                "id": f"t{n}",
                "uri": f"spotify:track:t{n}",
                "name": f"Track {n}",
                "duration_ms": 61500,
                **self.item,
            }
            for n in range(offset, end)
        ]
        more = "https://evil.com/next" if end < self.total else None
        return httpx.Response(200, json={"items": items, "next": more})


def spotify(handler: Handler, clock: Callable[[], float] = lambda: 0.0) -> SpotifyClient:
    return SpotifyClient(http(handler), httpx.BasicAuth("id", "secret"), clock=clock)


async def test_spotify_follows_every_page_by_offset() -> None:
    api = SpotifyApi(total=120)

    tracks = await spotify(api).tracks(ID)

    assert [track.position for track in tracks] == list(range(1, 121))
    assert tracks[0] == Track("t0", 1, "Track 0", 61.5, playable=True, uri="spotify:track:t0")
    assert api.offsets == [0, 50, 100]
    assert api.hosts == {"accounts.spotify.com", "api.spotify.com"}


async def test_spotify_stops_at_the_page_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(albums, "MAX_PAGES", 2)

    assert len(await spotify(SpotifyApi(total=500)).tracks(ID)) == 100


@pytest.mark.parametrize(
    ("item", "playable"),
    [
        ({"is_playable": True}, True),
        ({"is_playable": False}, False),
        ({"restrictions": {"reason": "market"}}, False),
    ],
)
async def test_spotify_reads_playability(item: dict[str, object], playable: bool) -> None:
    api = SpotifyApi(total=1)
    api.item = item

    assert [track.playable for track in await spotify(api).tracks(ID)] == [playable]


@pytest.mark.parametrize(
    ("names", "expected"),
    [(["Vessel"], "Vessel"), (["Vessel", "Rakhi Singh"], "Vessel, Rakhi Singh"), ([], None)],
)
async def test_spotify_reads_track_artists(names: list[str], expected: str | None) -> None:
    api = SpotifyApi(total=1)
    api.item = {"artists": [{"name": name} for name in names]}

    assert [track.artist for track in await spotify(api).tracks(ID)] == [expected]


async def test_spotify_caches_the_token_until_it_expires() -> None:
    now = 0.0
    api = SpotifyApi()
    client = spotify(api, clock=lambda: now)

    await asyncio.gather(client.tracks(ID), client.tracks(ID))
    now = 3539.0
    await client.tracks(ID)
    assert api.tokens == 1

    now = 3540.0
    await client.tracks(ID)
    assert api.tokens == 2


async def test_spotify_renews_a_revoked_token_once() -> None:
    api = SpotifyApi()
    api.expired = {"token1"}
    client = spotify(api)

    assert len(await client.tracks(ID)) == 2
    assert api.tokens == 2

    api.expired = {"token2", "token3"}
    with pytest.raises(AlbumServiceError, match="401"):
        await client.tracks(ID)


@pytest.mark.parametrize(
    ("response", "error", "message"),
    [
        (httpx.Response(404), AlbumNotFoundError, "not found"),
        (httpx.Response(400), AlbumNotFoundError, "not found"),
        (
            httpx.Response(403, json={"error": {"status": 403, "message": "Premium required"}}),
            AlbumServiceError,
            "403: Premium required",
        ),
        (httpx.Response(429), AlbumServiceError, "429: no reason"),
        (httpx.Response(200, text="<html>"), AlbumServiceError, "unexpected"),
        (redirect("https://evil.com/"), AlbumServiceError, "302"),
    ],
)
async def test_spotify_reports_bad_answers(
    response: httpx.Response, error: type[Exception], message: str
) -> None:
    api = SpotifyApi()

    def handler(request: httpx.Request) -> httpx.Response:
        return api(request) if request.url.path == "/api/token" else response

    with pytest.raises(error, match=message):
        await spotify(handler).tracks(ID)


@pytest.mark.parametrize(
    ("response", "message"),
    [(httpx.Response(400), "credentials"), (httpx.Response(200, json={}), "unexpected")],
)
async def test_spotify_reports_bad_token_answers(response: httpx.Response, message: str) -> None:
    with pytest.raises(AlbumServiceError, match=message) as caught:
        await spotify(lambda _: response).tracks(ID)

    assert "secret" not in str(caught.value)


@pytest.mark.parametrize(
    ("secret", "configured"), [(None, False), (SecretStr(" "), False), (SecretStr("s"), True)]
)
async def test_spotify_needs_both_credentials(secret: SecretStr | None, configured: bool) -> None:
    settings = DeadwaxSettings(
        spotify_client_id=SecretStr("id"),
        spotify_client_secret=secret,
    )
    transport = httpx.MockTransport(lambda _: page(KEY))

    async with open_album_sources(settings, transport=transport) as (spotify_client, client):
        assert (spotify_client is not None) is configured
        assert len(await client.tracks(URL)) == 1


STAMP: Final[int] = 1_800_000_000


def stream_of(name: str, *, stops: int | None = STAMP + 86400) -> str:
    query = "p=0&t=x&token=SECRET" if stops is None else f"p=0&ts={stops}&t=x&token=SECRET"
    return f"https://t4.bcbits.com/stream/{name}?{query}"


def album_page(*, stops: int | None = STAMP + 86400, version: str = "1") -> httpx.Response:
    return page(
        {"id": 1, "title": "A", "file": {"mp3-128": stream_of(f"a{version}", stops=stops)}},
        {"id": 2, "title": "B", "file": {"mp3-128": stream_of(f"b{version}", stops=stops)}},
    )


class Counting:
    def __init__(self, *, stops: int | None = STAMP + 86400) -> None:
        self.loads = 0
        self.stops = stops
        self.now = float(STAMP)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.loads += 1
        return album_page(stops=self.stops, version=str(self.loads))

    def client(self) -> BandcampClient:
        return BandcampClient(http(self), clock=lambda: self.now)


async def test_one_page_load_fills_the_streams_of_every_track() -> None:
    pages = Counting()
    client = pages.client()

    await client.tracks(URL)
    first = await client.stream_url(URL, "1")
    second = await client.stream_url(URL, "2")

    assert pages.loads == 1
    assert "a1" in first
    assert "b1" in second


async def test_a_stream_page_load_also_fills_the_store() -> None:
    pages = Counting()
    client = pages.client()

    await client.stream_url(URL, "1")
    await client.stream_url(URL, "2")

    assert pages.loads == 1


async def test_streams_are_reloaded_shortly_before_they_expire() -> None:
    pages = Counting()
    client = pages.client()
    await client.stream_url(URL, "1")

    pages.now = STAMP + 86400 - albums.STREAM_MARGIN - 1
    await client.stream_url(URL, "1")
    assert pages.loads == 1

    pages.now = STAMP + 86400 - albums.STREAM_MARGIN
    assert "a2" in await client.stream_url(URL, "1")
    assert pages.loads == 2


async def test_refresh_bypasses_the_stored_stream() -> None:
    pages = Counting()
    client = pages.client()
    await client.stream_url(URL, "1")

    assert "a2" in await client.stream_url(URL, "1", refresh=True)
    assert "a2" in await client.stream_url(URL, "1")
    assert pages.loads == 2


@pytest.mark.parametrize("stops", [None, STAMP - 5, STAMP + 10 * 86400])
async def test_streams_without_a_believable_expiry_are_kept_briefly(stops: int | None) -> None:
    pages = Counting(stops=stops)
    client = pages.client()
    await client.stream_url(URL, "1")

    pages.now = STAMP + albums.STREAM_FALLBACK - 1
    await client.stream_url(URL, "1")
    assert pages.loads == 1

    pages.now = STAMP + albums.STREAM_FALLBACK
    await client.stream_url(URL, "1")
    assert pages.loads == 2
    assert albums.STREAM_FALLBACK <= 600


def test_expiry_ignores_a_malformed_timestamp() -> None:
    url = "https://t4.bcbits.com/stream/x?ts=soon"

    assert albums.stream_expiry(url, 100.0) == 100.0 + albums.STREAM_FALLBACK


async def test_the_store_is_bounded_and_forgets_the_oldest_album(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(albums, "STREAM_ALBUMS", 2)
    pages = Counting()
    client = pages.client()
    urls = [f"https://c418.bandcamp.com/album/a{n}" for n in range(3)]
    for url in urls:
        await client.stream_url(url, "1")
    assert pages.loads == 3

    await client.stream_url(urls[1], "1")
    await client.stream_url(urls[2], "1")
    assert pages.loads == 3

    await client.stream_url(urls[0], "1")
    assert pages.loads == 4


async def test_streams_never_reach_the_logs_or_the_database(
    caplog: pytest.LogCaptureFixture,
) -> None:
    pages = Counting()
    client = pages.client()

    with caplog.at_level("DEBUG"):
        await client.tracks(URL)
        await client.stream_url(URL, "1")
        await client.stream_url(URL, "1", refresh=True)

    assert "SECRET" not in caplog.text
    assert "bcbits" not in caplog.text
