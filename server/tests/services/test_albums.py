from typing import Final

import pytest

from app.services.albums import (
    AlbumLink,
    AlbumService,
    SpotifyNotConfiguredError,
    UnsupportedAlbumUrlError,
    is_stream_url,
    parse_album_url,
)
from tests.fakes import FakeBandcampAlbums, FakeSpotifyAlbums

ID: Final[str] = "4aawyAB9vmqN3uQ7FjRGTy"
SPOTIFY: Final[str] = f"https://open.spotify.com/album/{ID}"
BANDCAMP: Final[str] = "https://c418.bandcamp.com/album/minecraft"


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
    service = AlbumService(spotify=spotify, bandcamp=FakeBandcampAlbums())

    album = await service.tracks(f"{SPOTIFY}?si=1")

    assert (album.service, album.url, album.uri) == ("spotify", SPOTIFY, f"spotify:album:{ID}")
    assert album.tracks == spotify.found
    assert spotify.calls == [ID]


async def test_bandcamp_works_without_spotify() -> None:
    bandcamp = FakeBandcampAlbums()
    service = AlbumService(spotify=None, bandcamp=bandcamp)

    album = await service.tracks(BANDCAMP + "?x=1")

    assert (album.service, album.url, album.uri) == ("bandcamp", BANDCAMP, None)
    assert await service.stream_url(BANDCAMP + "?x=1", "11") == "https://t4.bcbits.com/stream/11"
    assert bandcamp.calls == [BANDCAMP, BANDCAMP]
    with pytest.raises(SpotifyNotConfiguredError):
        await service.tracks(SPOTIFY)


async def test_streams_come_only_from_bandcamp() -> None:
    service = AlbumService(spotify=FakeSpotifyAlbums(), bandcamp=FakeBandcampAlbums())

    with pytest.raises(UnsupportedAlbumUrlError):
        await service.stream_url(SPOTIFY, "t1")
