from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Final
from unittest.mock import AsyncMock

import httpx
import pytest
from pydantic import SecretStr, ValidationError
from uyedig import (
    AdapterCheckpoint,
    AlbumQuery,
    ArtistIdentity,
    ArtistQuery,
    Artwork,
    ArtworkKind,
    Dossier,
    EntityKind,
    LabelRef,
    Link,
    LinkTarget,
    Provenance,
    RecordIdentity,
    Scope,
    Sourced,
    Tag,
    TagKind,
    describe_sources,
)

from app.config import Settings
from app.config.settings import SpotifySettings, UyedigSettings
from app.infra.uyedig import (
    ALBUM_LOOKUP_SOURCES,
    UyedigLookup,
    lookup_config,
    open_uyedig_lookup,
    to_lookup_result,
)
from app.services.lookup import CoverCandidate, LinkCandidate, TagCandidate

ALBUM_URL: Final[str] = "https://music.apple.com/us/album/animosity/123"
ITUNES_ALBUM: Final[Mapping[str, object]] = {
    "wrapperType": "collection",
    "artistName": "Daniel Crommie",
    "collectionName": "Animosity",
    "collectionId": 123,
    "collectionViewUrl": ALBUM_URL,
    "artistViewUrl": "https://music.apple.com/us/artist/daniel-crommie/9",
    "releaseDate": "2019-03-01T08:00:00Z",
    "primaryGenreName": "Electronic",
}


def sources(*names: str) -> list[Provenance]:
    return [Provenance(source=name) for name in names]


def test_lookup_config_uses_settings(tmp_path: Path) -> None:
    settings = Settings(
        data_dir=tmp_path,
        uyedig=UyedigSettings(
            trawl_url="http://trawl.test:8191/scrape",
            genius_token=SecretStr("genius"),
            soundcloud_client_id=SecretStr("soundcloud"),
            lastfm_api_key=SecretStr("lastfm"),
            adapter_timeout=5,
            concurrency=3,
        ),
        spotify=SpotifySettings(client_id=SecretStr("id")),
    )

    config = lookup_config(settings)

    assert config.cache.path == tmp_path / "uyedig-cache.sqlite"
    assert config.http.browser_backend == "trawl"
    assert str(config.http.trawl_url) == "http://trawl.test:8191/scrape"
    assert (config.http.timeout, config.http.remote_timeout) == (15, 5)
    assert config.sources.genius.token == SecretStr("genius")
    assert config.sources.soundcloud.client_id == SecretStr("soundcloud")
    assert (config.adapter_timeout, config.concurrency) == (5, 3)
    assert config.sources.lastfm.api_key == SecretStr("lastfm")
    assert config.sources.spotify.client_id == SecretStr("id")
    assert config.sources.discogs.token is None


def test_lookup_config_sends_only_the_named_sources_through_the_proxy(tmp_path: Path) -> None:
    proxy = SecretStr("http://proxy.test:3128")
    settings = Settings(
        data_dir=tmp_path,
        uyedig=UyedigSettings(
            discogs_token=SecretStr("discogs"), proxy_url=proxy, proxy_sources=["kexp", "discogs"]
        ),
    )

    config = lookup_config(settings)

    assert config.client_settings("kexp").proxy == proxy
    assert config.client_settings("discogs").proxy == proxy
    assert config.sources.discogs.token == SecretStr("discogs")
    assert config.client_settings("allmusic").proxy is None


def test_lookup_config_rejects_an_unknown_proxy_source(tmp_path: Path) -> None:
    uyedig = UyedigSettings(proxy_url=SecretStr("http://proxy.test:3128"), proxy_sources=["kexpp"])

    with pytest.raises(ValidationError, match="kexpp"):
        lookup_config(Settings(data_dir=tmp_path, uyedig=uyedig))


def test_lookup_config_pins_the_shared_album_sources(tmp_path: Path) -> None:
    expected = (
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

    config = lookup_config(Settings(data_dir=tmp_path))

    assert config.default_sources == ALBUM_LOOKUP_SOURCES == expected
    adapters = {source.source: source for source in describe_sources(config)}
    for name in ALBUM_LOOKUP_SOURCES:
        assert EntityKind.ALBUM in adapters[name].kinds


def test_dossier_maps_to_lookup_result() -> None:
    album = AlbumQuery(artist="daniel crommie", title="animosity")
    dossier = Dossier(
        query=album,
        identity=RecordIdentity(
            artist=Sourced[str](value="Daniel Crommie", sources=sources("musicbrainz")),
            title=Sourced[str](value="Animosity", sources=sources("musicbrainz")),
            date=Sourced[str](value="2019-03", sources=sources("musicbrainz")),
            labels=[
                LabelRef(name="Mental Experience", sources=sources("discogs")),
                LabelRef(name="Other", sources=sources("musicbrainz")),
            ],
        ),
        tags=[
            Tag(
                name="Dungeon Synth",
                kind=TagKind.GENRE,
                weight=0.8,
                scope=Scope.RELEASE,
                sources=sources("discogs", "lastfm", "discogs"),
            ),
            Tag(
                name="Late Night",
                kind=TagKind.STYLE,
                scope=Scope.RELEASE,
                context_url="https://nts.live/episode",
                sources=sources("nts"),
            ),
        ],
        links=[
            Link(
                service="bandcamp",
                url="https://crommie.bandcamp.com/album/animosity",
                target=LinkTarget.ALBUM,
                sources=sources("bandcamp", "odesli"),
            ),
        ],
        generated_at=datetime(2026, 12, 1, tzinfo=UTC),
    )

    result = to_lookup_result(dossier, "0.3.0")

    assert (result.artist, result.title, result.date) == ("Daniel Crommie", "Animosity", "2019-03")
    assert result.labels == ("Mental Experience", "Other")
    assert result.tags == (TagCandidate("Dungeon Synth", "genre", 0.8, 2),)
    assert result.links == (
        LinkCandidate("bandcamp", "https://crommie.bandcamp.com/album/animosity", "album", 2),
    )
    assert result.cover_candidates == ()
    assert result.uyedig_version == "0.3.0"
    assert Dossier.model_validate(result.dossier_json) == dossier


def test_non_record_identity_maps_to_empty_facts() -> None:
    dossier = Dossier(
        query=ArtistQuery(name="Burial"),
        identity=ArtistIdentity(),
        generated_at=datetime(2026, 12, 1, tzinfo=UTC),
    )

    result = to_lookup_result(dossier, "0.3.0")

    assert (result.artist, result.title, result.date, result.labels) == (None, None, None, ())


async def test_lookup_through_mock_transport(tmp_path: Path) -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json={"results": [ITUNES_ALBUM]})

    settings = Settings(data_dir=tmp_path)
    transport = httpx.MockTransport(handler)

    async with open_uyedig_lookup(settings, transport=transport, include=["itunes"]) as lookup:
        result = await lookup.lookup("Daniel Crommie", "Animosity")

    assert [r.url.host for r in requests] == ["itunes.apple.com"]
    assert (result.artist, result.title, result.date) == (
        "Daniel Crommie",
        "Animosity",
        "2019-03-01",
    )
    assert result.tags == (TagCandidate("Electronic", "genre", None, 1),)
    assert LinkCandidate("apple_music", ALBUM_URL, "album", 1) in result.links
    assert result.dossier_json["query"] == {
        "kind": "album",
        "url": None,
        "ids": {},
        "artist": "Daniel Crommie",
        "title": "Animosity",
        "year": None,
        "label": None,
        "catalog_number": None,
        "barcode": None,
        "release_type": None,
        "country": None,
        "format": None,
    }
    assert (tmp_path / "uyedig-cache.sqlite").exists()


async def test_archive_lookup_uses_release_url_and_catalog_number(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/lookup"
        assert request.url.params["id"] == "123"
        return httpx.Response(200, json={"results": [ITUNES_ALBUM]})

    async with open_uyedig_lookup(
        Settings(data_dir=tmp_path), include=["itunes"], transport=httpx.MockTransport(handler)
    ) as lookup:
        found, sources = await lookup.lookup_archive(
            {
                "artist": "Daniel Crommie",
                "album": "Animosity",
                "year": None,
                "label": None,
                "url": ALBUM_URL,
                "catalog_number": "TEST001",
            }
        )

    assert found.title == "Animosity"
    assert sources == {"itunes"}
    assert AlbumQuery.model_validate(found.dossier_json["query"]).catalog_number == "TEST001"


async def test_archive_lookup_confirms_adapter_completion(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        items = [ITUNES_ALBUM] if "Daniel" in request.url.params["term"] else []
        return httpx.Response(200, json={"results": items})

    checkpoints: list[AdapterCheckpoint] = []
    async with open_uyedig_lookup(
        Settings(data_dir=tmp_path), include=["itunes"], transport=httpx.MockTransport(handler)
    ) as lookup:
        found, found_sources = await lookup.lookup_archive(
            {"artist": "Daniel Crommie", "album": "Animosity", "year": None, "label": None},
            on_checkpoint=checkpoints.append,
        )
        missing, missing_sources = await lookup.lookup_archive(
            {"artist": "Other", "album": "Unknown", "year": None, "label": None},
            on_checkpoint=checkpoints.append,
        )

    def unexpected(request: httpx.Request) -> httpx.Response:
        pytest.fail(f"Replay requested {request.url}")

    async with open_uyedig_lookup(
        Settings(data_dir=tmp_path / "empty"),
        include=["itunes"],
        transport=httpx.MockTransport(unexpected),
    ) as lookup:
        replayed, replayed_sources = await lookup.lookup_archive(
            {"artist": "Daniel Crommie", "album": "Animosity", "year": None, "label": None},
            resume=checkpoints[:1],
        )
        absent, absent_sources = await lookup.lookup_archive(
            {"artist": "Other", "album": "Unknown", "year": None, "label": None},
            resume=checkpoints[1:],
        )

    assert [entry.outcome for entry in checkpoints] == ["ok", "absent"]
    assert replayed_sources == absent_sources == frozenset({"itunes"})
    assert replayed.title == found.title
    assert absent.dossier_json["errors"] == missing.dossier_json["errors"]

    assert found_sources == missing_sources == frozenset({"itunes"})
    assert found.title == "Animosity"
    assert missing.dossier_json["errors"] == [
        {
            "source": "itunes",
            "kind": "not_found",
            "reason": "no matching iTunes item",
            "url": None,
            "access": None,
        }
    ]


async def test_archive_replay_retries_a_failed_adapter_and_rebuilds_later_context(
    tmp_path: Path,
) -> None:
    async def blocked(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "itunes.apple.com"
        return httpx.Response(403)

    checkpoints: list[AdapterCheckpoint] = []
    sources = ["itunes", "odesli"]
    async with open_uyedig_lookup(
        Settings(data_dir=tmp_path / "first"),
        include=sources,
        transport=httpx.MockTransport(blocked),
    ) as lookup:
        await lookup.lookup_archive(
            {"artist": "Daniel Crommie", "album": "Animosity", "year": None, "label": None},
            on_checkpoint=checkpoints.append,
        )

    assert {entry.source: entry.outcome for entry in checkpoints} == {
        "itunes": "failed",
        "odesli": "absent",
    }

    requests: list[str] = []

    def recovered(request: httpx.Request) -> httpx.Response:
        requests.append(request.url.host)
        if request.url.host == "itunes.apple.com":
            return httpx.Response(200, json={"results": [ITUNES_ALBUM]})
        return httpx.Response(404)

    fresh: list[AdapterCheckpoint] = []
    async with open_uyedig_lookup(
        Settings(data_dir=tmp_path / "second"),
        include=sources,
        transport=httpx.MockTransport(recovered),
    ) as lookup:
        found, completed = await lookup.lookup_archive(
            {"artist": "Daniel Crommie", "album": "Animosity", "year": None, "label": None},
            resume=checkpoints,
            on_checkpoint=fresh.append,
        )

    assert requests == ["itunes.apple.com", "song.link"]
    assert fresh[-1].source == "odesli"
    assert fresh[-1].context_key != checkpoints[-1].context_key
    assert found.title == "Animosity"
    assert completed == frozenset(sources)


def test_front_covers_of_the_album_map_to_candidates_in_order() -> None:
    def art(
        kind: ArtworkKind, url: str, scope: Scope, *names: str, size: int | None = None
    ) -> Artwork:
        return Artwork(
            kind=kind,
            url=url,
            width=size,
            height=size,
            thumbnail_url=f"{url}?t" if size else None,
            scope=scope,
            sources=sources(*names),
        )

    dossier = Dossier(
        query=AlbumQuery(artist="a", title="b"),
        identity=RecordIdentity(),
        generated_at=datetime(2026, 12, 1, tzinfo=UTC),
        artwork=[
            art(ArtworkKind.FRONT, "https://x/big", Scope.RELEASE, "deezer", "spotify", size=1400),
            art(ArtworkKind.BACK, "https://x/back", Scope.RELEASE, "musicbrainz"),
            art(ArtworkKind.FRONT, "https://x/artist", Scope.ARTIST, "discogs"),
            art(ArtworkKind.FRONT, "https://x/caa", Scope.RELEASE_GROUP, "musicbrainz"),
            art(ArtworkKind.FRONT, "https://x/big", Scope.RELEASE, "itunes"),
        ],
    )

    result = to_lookup_result(dossier, "0.4.0")

    assert result.cover_candidates == (
        CoverCandidate("https://x/big", 1400, 1400, "deezer, spotify", "https://x/big?t"),
        CoverCandidate("https://x/caa", None, None, "musicbrainz", None),
    )


async def test_lookup_passes_hints_to_the_query(tmp_path: Path) -> None:
    client = AsyncMock()
    client.lookup.return_value = Dossier(
        query=AlbumQuery(artist="A", title="B"),
        identity=RecordIdentity(),
        generated_at=datetime(2026, 12, 1, tzinfo=UTC),
    )

    await UyedigLookup(client).lookup("A", "B", year=2019, label="Label")
    await UyedigLookup(client).lookup("A", "B")

    first, second = (call.args[0].query for call in client.lookup.await_args_list)
    assert (first.year, first.label) == (2019, "Label")
    assert (second.year, second.label) == (None, None)


async def test_lookup_requests_artwork_with_the_minimum_size(tmp_path: Path) -> None:
    settings = Settings(data_dir=tmp_path)
    settings.covers.min_size = 1200
    itunes = {**ITUNES_ALBUM, "artworkUrl100": "https://is1.example/100x100bb.jpg"}

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"results": [itunes]})

    transport = httpx.MockTransport(handler)
    async with open_uyedig_lookup(settings, transport=transport, include=["itunes"]) as lookup:
        result = await lookup.lookup("Daniel Crommie", "Animosity")

    assert all(c.url.startswith("https://is1.example/") for c in result.cover_candidates)
    assert result.cover_candidates
