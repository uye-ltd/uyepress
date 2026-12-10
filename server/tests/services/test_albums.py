import asyncio
from datetime import timedelta
from typing import Final

import pytest
from structlog.testing import capture_logs

from app.services.albums import (
    CACHE_MAX_AGE,
    AlbumLink,
    AlbumNotFoundError,
    AlbumService,
    AlbumServiceError,
    CachedTracks,
    SpotifyNotConfiguredError,
    Track,
    UnsupportedAlbumUrlError,
    is_stream_url,
    parse_album_url,
)
from tests.fakes import FakeBandcampAlbums, FakeClock, FakeSpotifyAlbums, MemoryAlbumCache

ID: Final[str] = "4aawyAB9vmqN3uQ7FjRGTy"
SPOTIFY: Final[str] = f"https://open.spotify.com/album/{ID}"
BANDCAMP: Final[str] = "https://c418.bandcamp.com/album/minecraft"


def service_of(
    *,
    spotify: FakeSpotifyAlbums | None = None,
    bandcamp: FakeBandcampAlbums | None = None,
) -> tuple[AlbumService, MemoryAlbumCache, FakeClock]:
    cache, clock = MemoryAlbumCache(), FakeClock()
    service = AlbumService(
        spotify=spotify,
        bandcamp=bandcamp or FakeBandcampAlbums(),
        cache=cache,
        clock=clock,
    )
    return service, cache, clock


@pytest.mark.parametrize(
    "url",
    [
        SPOTIFY,
        f"{SPOTIFY}?si=abc#x",
        f"{SPOTIFY}/",
        f"https://open.spotify.com/intl-de/album/{ID}",
        f"https://open.spotify.com/intl-pt-BR/album/{ID}?si=1",
        f"https://OPEN.spotify.com:443/album/{ID}",
    ],
)
def test_parses_spotify_albums(url: str) -> None:
    assert parse_album_url(url) == AlbumLink("spotify", SPOTIFY, ID)


@pytest.mark.parametrize("url", [BANDCAMP, f"{BANDCAMP}/", f"{BANDCAMP}?from=x#y"])
def test_parses_bandcamp_albums(url: str) -> None:
    assert parse_album_url(url) == AlbumLink("bandcamp", BANDCAMP)


@pytest.mark.parametrize(
    "url",
    [
        "",
        "spotify:album:" + ID,
        f"http://open.spotify.com/album/{ID}",
        f"https://open.spotify.com:8443/album/{ID}",
        f"https://user@open.spotify.com/album/{ID}",
        f"https://@open.spotify.com/album/{ID}",
        f"https://open.spotify.com.evil.com/album/{ID}",
        f"https://spotify.com/album/{ID}",
        f"https://open.spotify.com/track/{ID}",
        f"https://open.spotify.com/album/{ID}/../x",
        "https://open.spotify.com/album/short",
        "http://c418.bandcamp.com/album/x",
        "ftp://c418.bandcamp.com/album/x",
        "https://evilbandcamp.com/album/x",
        "https://bandcamp.com/album/x",
        "https://bandcamp.com.evil.com/album/x",
        "https://a.bandcamp.com.evil.com/album/x",
        "https://a.evilbandcamp.com/album/x",
        "https://evil.com#.bandcamp.com/album/x",
        "https://evil.com\\.bandcamp.com/album/x",
        "https://a.bandcamp.com./album/x",
        "https://.bandcamp.com/album/x",
        "https://a.bandcamp.com@evil.com/album/x",
        "https://user:pw@a.bandcamp.com/album/x",
        "https://a.bandcamp.com:8080/album/x",
        "https://a.bandcamp.com:bad/album/x",
        "https://[::1/album/x",
        "https://127.0.0.1/album/x",
        "https://a.bandcamp.com/track/x",
        "https://a.bandcamp.com/album/",
        "https://a.bandcamp.com/album/../track/x",
        "https://a.band\ncamp.com/album/x",
        "https://a.bandcamp.com/album/x\x00",
        "https:///album/x",
    ],
)
def test_rejects_other_urls(url: str) -> None:
    with pytest.raises(UnsupportedAlbumUrlError):
        parse_album_url(url)


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("https://t4.bcbits.com/stream/x?token=1", True),
        ("http://t4.bcbits.com/stream/x", False),
        ("https://bcbits.com/stream/x", False),
        ("https://evilbcbits.com/x", False),
        ("https://t4.bcbits.com.evil.com/x", False),
        ("https://u@t4.bcbits.com/x", False),
        ("https://t4.bcbits.com:81/x", False),
        ("//t4.bcbits.com/x", False),
    ],
)
def test_recognizes_stream_urls(url: str, expected: bool) -> None:
    assert is_stream_url(url) is expected


async def test_lists_spotify_tracks() -> None:
    spotify = FakeSpotifyAlbums()
    service = service_of(spotify=spotify)[0]

    album = await service.tracks(f"{SPOTIFY}?si=1")

    assert (album.service, album.url, album.uri) == ("spotify", SPOTIFY, f"spotify:album:{ID}")
    assert album.tracks == spotify.found
    assert spotify.calls == [ID]


async def test_bandcamp_works_without_spotify() -> None:
    bandcamp = FakeBandcampAlbums()
    service = service_of(spotify=None, bandcamp=bandcamp)[0]

    album = await service.tracks(BANDCAMP + "?x=1")

    assert (album.service, album.url, album.uri) == ("bandcamp", BANDCAMP, None)
    assert await service.stream_url(BANDCAMP + "?x=1", "11") == "https://t4.bcbits.com/stream/11"
    assert bandcamp.calls == [BANDCAMP, BANDCAMP]
    with pytest.raises(SpotifyNotConfiguredError):
        await service.tracks(SPOTIFY)


async def test_streams_come_only_from_bandcamp() -> None:
    service = service_of()[0]

    with pytest.raises(UnsupportedAlbumUrlError):
        await service.stream_url(SPOTIFY, "t1")


GOOD: Final[tuple[Track, ...]] = (Track("a", 1, "A", 1.0, playable=True),)
OLD: Final[tuple[Track, ...]] = (Track("old", 1, "Old", 1.0, playable=True),)
BROKEN: Final[tuple[Track, ...]] = (*GOOD, Track("b", 2, "B", 1.0, playable=False))


async def settle(service: AlbumService) -> None:
    await asyncio.gather(*service._flights.values(), return_exceptions=True)


async def test_stores_a_complete_list_and_serves_it_without_a_request() -> None:
    spotify = FakeSpotifyAlbums(found=GOOD)
    service, cache, clock = service_of(spotify=spotify)

    first = await service.tracks(SPOTIFY)
    clock.advance(86400)
    second = await service.tracks(f"{SPOTIFY}?si=2")

    assert first == second
    assert spotify.calls == [ID]
    assert cache.entries[SPOTIFY].tracks == GOOD


async def test_a_fresh_entry_needs_no_spotify_credentials() -> None:
    service, cache, clock = service_of(spotify=None)
    cache.entries[SPOTIFY] = CachedTracks(GOOD, clock.now())

    assert (await service.tracks(SPOTIFY)).tracks == GOOD


async def test_a_stale_entry_is_served_and_refreshed_in_the_background() -> None:
    spotify = FakeSpotifyAlbums(found=GOOD)
    service, cache, clock = service_of(spotify=spotify)
    cache.entries[SPOTIFY] = CachedTracks(OLD, clock.now() - CACHE_MAX_AGE)

    album = await service.tracks(SPOTIFY)
    await settle(service)

    assert album.tracks == OLD
    assert spotify.calls == [ID]
    assert cache.entries[SPOTIFY] == CachedTracks(GOOD, clock.now())


async def test_an_entry_just_under_the_age_limit_is_fresh() -> None:
    spotify = FakeSpotifyAlbums(found=GOOD)
    service, cache, clock = service_of(spotify=spotify)
    cache.entries[SPOTIFY] = CachedTracks(OLD, clock.now() - CACHE_MAX_AGE + timedelta(seconds=1))

    await service.tracks(SPOTIFY)

    assert spotify.calls == []


async def test_a_stale_entry_survives_an_outage_and_the_failure_is_logged() -> None:
    spotify = FakeSpotifyAlbums(error=AlbumServiceError("Spotify is unavailable"))
    service, cache, clock = service_of(spotify=spotify)
    stale = CachedTracks(OLD, clock.now() - CACHE_MAX_AGE)
    cache.entries[SPOTIFY] = stale

    with capture_logs() as logs:
        album = await service.tracks(SPOTIFY)
        await settle(service)

    assert album.tracks == OLD
    assert cache.entries[SPOTIFY] == stale
    assert [entry["event"] for entry in logs] == ["album_fetch_failed"]


async def test_a_stale_entry_without_spotify_is_served_without_a_fetch() -> None:
    service, cache, clock = service_of(spotify=None)
    cache.entries[SPOTIFY] = CachedTracks(OLD, clock.now() - CACHE_MAX_AGE)

    assert (await service.tracks(SPOTIFY)).tracks == OLD
    assert not service._flights


async def test_a_vanished_album_is_dropped() -> None:
    spotify = FakeSpotifyAlbums(error=AlbumNotFoundError())
    service, cache, clock = service_of(spotify=spotify)
    cache.entries[SPOTIFY] = CachedTracks(OLD, clock.now() - CACHE_MAX_AGE)

    await service.tracks(SPOTIFY)
    await settle(service)
    assert SPOTIFY not in cache.entries

    cache.entries[SPOTIFY] = CachedTracks(OLD, clock.now())
    with pytest.raises(AlbumNotFoundError):
        await service.tracks(SPOTIFY, refresh=True)
    assert SPOTIFY not in cache.entries


@pytest.mark.parametrize("found", [(), BROKEN])
async def test_an_incomplete_album_is_never_stored_and_deletes_the_old_entry(
    found: tuple[Track, ...],
) -> None:
    spotify = FakeSpotifyAlbums(found=found)
    service, cache, clock = service_of(spotify=spotify)

    assert (await service.tracks(SPOTIFY)).tracks == found
    assert (await service.tracks(SPOTIFY)).tracks == found
    assert spotify.calls == [ID, ID]
    assert cache.entries == {}

    cache.entries[SPOTIFY] = CachedTracks(OLD, clock.now())
    assert (await service.tracks(SPOTIFY, refresh=True)).tracks == found
    assert cache.entries == {}


async def test_an_incomplete_stored_entry_counts_as_missing() -> None:
    spotify = FakeSpotifyAlbums(found=GOOD)
    service, cache, clock = service_of(spotify=spotify)
    cache.entries[SPOTIFY] = CachedTracks(BROKEN, clock.now())

    assert (await service.tracks(SPOTIFY)).tracks == GOOD


async def test_refresh_fetches_and_propagates_errors_keeping_the_entry() -> None:
    spotify = FakeSpotifyAlbums(found=GOOD)
    service, cache, clock = service_of(spotify=spotify)
    cache.entries[SPOTIFY] = CachedTracks(OLD, clock.now())

    assert (await service.tracks(SPOTIFY, refresh=True)).tracks == GOOD
    assert cache.entries[SPOTIFY].tracks == GOOD

    spotify.error = AlbumServiceError("down")
    with pytest.raises(AlbumServiceError):
        await service.tracks(SPOTIFY, refresh=True)
    assert cache.entries[SPOTIFY].tracks == GOOD


async def test_refresh_without_spotify_is_an_error() -> None:
    service, cache, clock = service_of(spotify=None)
    cache.entries[SPOTIFY] = CachedTracks(OLD, clock.now())

    with pytest.raises(SpotifyNotConfiguredError):
        await service.tracks(SPOTIFY, refresh=True)
    assert cache.entries[SPOTIFY].tracks == OLD


async def test_errors_are_not_cached() -> None:
    bandcamp = FakeBandcampAlbums(error=AlbumServiceError("down"))
    service, cache, _ = service_of(bandcamp=bandcamp)

    for _ in range(2):
        with pytest.raises(AlbumServiceError):
            await service.tracks(BANDCAMP)

    assert cache.entries == {}
    assert bandcamp.calls == [BANDCAMP, BANDCAMP]


async def test_concurrent_requests_share_one_fetch() -> None:
    gate = asyncio.Event()
    bandcamp = FakeBandcampAlbums(found=GOOD, gate=gate)
    service, _, _ = service_of(bandcamp=bandcamp)

    first = asyncio.create_task(service.tracks(BANDCAMP))
    second = asyncio.create_task(service.tracks(f"{BANDCAMP}/?x=1", refresh=True))
    third = asyncio.create_task(service.tracks(BANDCAMP))
    await bandcamp.started.wait()
    await asyncio.sleep(0)

    first.cancel()
    gate.set()
    results = await asyncio.gather(second, third)

    assert bandcamp.calls == [BANDCAMP]
    assert all(result.tracks == GOOD for result in results)
    assert first.cancelled()


async def test_a_failed_fetch_reaches_every_waiting_request() -> None:
    gate = asyncio.Event()
    bandcamp = FakeBandcampAlbums(error=AlbumServiceError("down"), gate=gate)
    service, _, _ = service_of(bandcamp=bandcamp)

    tasks = [asyncio.create_task(service.tracks(BANDCAMP)) for _ in range(2)]
    await asyncio.sleep(0)
    gate.set()
    results = await asyncio.gather(*tasks, return_exceptions=True)

    assert all(isinstance(result, AlbumServiceError) for result in results)
    assert bandcamp.calls == [BANDCAMP]


async def test_closing_cancels_running_fetches() -> None:
    bandcamp = FakeBandcampAlbums(gate=asyncio.Event())
    service, _, _ = service_of(bandcamp=bandcamp)

    waiting = asyncio.create_task(service.tracks(BANDCAMP))
    await bandcamp.started.wait()
    await service.aclose()

    with pytest.raises(asyncio.CancelledError):
        await waiting
    assert not service._flights


async def test_a_failing_cache_does_not_break_the_player() -> None:
    spotify = FakeSpotifyAlbums(found=GOOD)
    service, cache, _ = service_of(spotify=spotify)
    cache.error = RuntimeError("database is locked")

    with capture_logs() as logs:
        album = await service.tracks(SPOTIFY)
        await service.tracks(SPOTIFY, refresh=True)

    assert album.tracks == GOOD
    assert spotify.calls == [ID, ID]
    assert {entry["action"] for entry in logs if entry["event"] == "album_cache_failed"} == {
        "get",
        "put",
    }

    spotify.found = ()
    await service.tracks(SPOTIFY, refresh=True)


async def test_stream_refresh_is_passed_on() -> None:
    bandcamp = FakeBandcampAlbums()
    service, _, _ = service_of(bandcamp=bandcamp)

    await service.stream_url(BANDCAMP, "11")
    await service.stream_url(BANDCAMP, "11", refresh=True)

    assert bandcamp.refreshes == [False, True]


async def test_an_unexpected_failure_is_logged_with_its_trace() -> None:
    service, _, _ = service_of(bandcamp=FakeBandcampAlbums(error=RuntimeError("boom")))

    with capture_logs() as logs, pytest.raises(RuntimeError):
        await service.tracks(BANDCAMP)

    assert [entry["event"] for entry in logs] == ["album_fetch_crashed"]
