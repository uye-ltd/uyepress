from typing import Final

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.api.dependencies.albums import get_album_service
from app.config import Settings
from app.config.settings import SpotifySettings
from app.main import create_app
from app.services.albums import (
    AlbumNotFoundError,
    AlbumService,
    AlbumServiceError,
    TrackNotPlayableError,
)
from tests.api.test_reviews import assert_problem
from tests.fakes import (
    FakeBandcampAlbums,
    FakeClock,
    FakeLookup,
    FakeSpotifyAlbums,
    FakeTelegramGateway,
    MemoryAlbumCache,
)
from tests.realm import FakeRealm, bearer

ID: Final[str] = "4aawyAB9vmqN3uQ7FjRGTy"
SPOTIFY: Final[str] = f"https://open.spotify.com/album/{ID}"
BANDCAMP: Final[str] = "https://c418.bandcamp.com/album/minecraft"
TRACKS: Final[str] = "/api/v1/albums/tracks"


@pytest.fixture
def spotify() -> FakeSpotifyAlbums:
    return FakeSpotifyAlbums()


@pytest.fixture
def bandcamp() -> FakeBandcampAlbums:
    return FakeBandcampAlbums()


@pytest.fixture
def player(
    app: FastAPI,
    client: TestClient,
    spotify: FakeSpotifyAlbums,
    bandcamp: FakeBandcampAlbums,
) -> TestClient:
    service = AlbumService(
        spotify=spotify,
        bandcamp=bandcamp,
        cache=MemoryAlbumCache(),
        clock=FakeClock(),
    )
    app.dependency_overrides[get_album_service] = lambda: service
    return client


def test_lists_spotify_tracks(player: TestClient) -> None:
    response = player.get(TRACKS, params={"url": f"{SPOTIFY}?si=1"})

    assert response.status_code == 200
    assert response.json() == {
        "service": "spotify",
        "url": SPOTIFY,
        "uri": f"spotify:album:{ID}",
        "tracks": [
            {
                "id": "t1",
                "position": 1,
                "title": "One",
                "duration_seconds": 61.5,
                "playable": True,
                "uri": "spotify:track:t1",
                "artist": "Vessel",
            },
            {
                "id": "t2",
                "position": 2,
                "title": "Two",
                "duration_seconds": 30.0,
                "playable": False,
                "uri": "spotify:track:t2",
                "artist": None,
            },
        ],
    }


def test_lists_bandcamp_tracks(player: TestClient) -> None:
    body = player.get(TRACKS, params={"url": BANDCAMP}).json()

    assert (body["service"], body["url"], body["uri"]) == ("bandcamp", BANDCAMP, None)
    assert body["tracks"][0]["uri"] is None


def test_refresh_reaches_the_service(
    player: TestClient,
    spotify: FakeSpotifyAlbums,
    bandcamp: FakeBandcampAlbums,
) -> None:
    spotify.found = spotify.found[:1]
    player.get(TRACKS, params={"url": SPOTIFY})
    player.get(TRACKS, params={"url": SPOTIFY})
    assert spotify.calls == [ID]
    player.get(TRACKS, params={"url": SPOTIFY, "refresh": "true"})
    assert spotify.calls == [ID, ID]

    player.get(f"{TRACKS}/11/stream", params={"url": BANDCAMP})
    response = player.get(f"{TRACKS}/11/stream", params={"url": BANDCAMP, "refresh": "true"})
    assert bandcamp.refreshes == [False, True]
    assert response.headers["cache-control"] == "no-store"


def test_resolves_a_stream(player: TestClient) -> None:
    response = player.get(f"{TRACKS}/11/stream", params={"url": BANDCAMP})

    assert response.json() == {"url": "https://t4.bcbits.com/stream/11"}
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize(
    ("error", "status", "name"),
    [
        (AlbumNotFoundError(), 404, "album-not-found"),
        (TrackNotPlayableError(), 404, "track-not-playable"),
        (AlbumServiceError("down"), 502, "album-service-unavailable"),
    ],
)
def test_reports_errors(
    player: TestClient,
    bandcamp: FakeBandcampAlbums,
    error: Exception,
    status: int,
    name: str,
) -> None:
    bandcamp.error = error

    for path in (TRACKS, f"{TRACKS}/11/stream"):
        response = player.get(path, params={"url": BANDCAMP})
        assert_problem(response, status)
        assert response.json()["type"] == f"urn:uyepress:problem:{name}"


def test_rejects_unsupported_urls(player: TestClient) -> None:
    unsupported = "urn:uyepress:problem:unsupported-album-url"
    for path, url in (
        (TRACKS, "https://bandcamp.com.evil.com/album/x"),
        (f"{TRACKS}/t1/stream", SPOTIFY),
    ):
        response = player.get(path, params={"url": url})
        assert_problem(response, 422)
        assert response.json()["type"] == unsupported

    missing = player.get(TRACKS)
    assert_problem(missing, 422)
    assert missing.json()["type"] == "about:blank"


def test_works_without_spotify_credentials(client: TestClient) -> None:
    response = client.get(TRACKS, params={"url": SPOTIFY})

    assert_problem(response, 503)
    assert response.json()["type"] == "urn:uyepress:problem:spotify-not-configured"
    assert client.get("/api/v1/albums/spotify-client").json() == {"client_id": None}


def test_gives_the_client_id_without_the_secret(settings: Settings, realm: FakeRealm) -> None:
    configured = settings.model_copy(
        update={
            "spotify": SpotifySettings(
                client_id=SecretStr("public-id"),
                client_secret=SecretStr("hidden"),
            ),
        },
    )
    app = create_app(
        configured,
        reference_lookup=FakeLookup(),
        telegram_gateway=FakeTelegramGateway(),
        identity_verifier=realm.verifier(),
    )

    with TestClient(
        app,
        base_url="http://localhost",
        headers=bearer(realm.token()),
    ) as client:
        response = client.get("/api/v1/albums/spotify-client")

    assert response.json() == {"client_id": "public-id"}
