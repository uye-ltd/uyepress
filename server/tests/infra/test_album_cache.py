from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from sqlalchemy import text

from app.infra import models
from app.infra.album_cache import SqlAlbumCache, track_from_json, track_to_json
from app.infra.db import Database
from app.services.albums import CachedTracks, Track
from tests.fakes import START

URL = "https://c418.bandcamp.com/album/minecraft"
TRACKS = (
    Track("a", 1, "A", 61.5, playable=True, uri="spotify:track:a"),
    Track("b", 2, "B", 30.0, playable=True, artist="Vessel"),
)


@pytest.fixture
async def database(tmp_path: Path) -> AsyncIterator[Database]:
    database = Database(tmp_path / "uyepress.db")
    await database.open()
    yield database
    await database.close()


async def test_stores_replaces_and_deletes_entries(database: Database) -> None:
    cache = SqlAlbumCache(database.sessions)
    assert await cache.get(URL) is None

    await cache.put(URL, CachedTracks(TRACKS, START))
    assert await cache.get(URL) == CachedTracks(TRACKS, START)

    await cache.put(URL, CachedTracks(TRACKS[:1], START))
    assert await cache.get(URL) == CachedTracks(TRACKS[:1], START)

    await cache.delete(URL)
    await cache.delete(URL)
    assert await cache.get(URL) is None


async def test_entries_survive_a_restart(tmp_path: Path) -> None:
    path = tmp_path / "uyepress.db"
    first = Database(path)
    await first.open()
    await SqlAlbumCache(first.sessions).put(URL, CachedTracks(TRACKS, START))
    await first.close()

    second = Database(path)
    await second.open()
    try:
        assert await SqlAlbumCache(second.sessions).get(URL) == CachedTracks(TRACKS, START)
    finally:
        await second.close()


@pytest.mark.parametrize(
    "stored",
    [
        "not json",
        "{}",
        '[{"id": 1}]',
        '["x"]',
        '[{"id": "a", "position": "1", "title": "A", "duration_seconds": 1, "playable": true,'
        ' "artist": null}]',
    ],
)
async def test_an_unreadable_row_is_a_miss(database: Database, stored: str) -> None:
    async with database.sessions() as session:
        await session.execute(
            text("INSERT INTO album_cache (url, tracks, fetched_at) VALUES (:u, :t, :f)"),
            {"u": URL, "t": stored, "f": "2026-01-01 00:00:00.000000"},
        )
        await session.commit()

    assert await SqlAlbumCache(database.sessions).get(URL) is None


async def test_an_unreadable_timestamp_is_a_miss(database: Database) -> None:
    async with database.sessions() as session:
        await session.execute(
            text("INSERT INTO album_cache (url, tracks, fetched_at) VALUES (:u, '[]', 'soon')"),
            {"u": URL},
        )
        await session.commit()

    assert await SqlAlbumCache(database.sessions).get(URL) is None


def test_maps_tracks_to_json_and_back() -> None:
    for track in TRACKS:
        assert track_from_json(track_to_json(track)) == track
    assert track_from_json({**track_to_json(TRACKS[0]), "duration_seconds": True}) is None
    assert track_from_json({**track_to_json(TRACKS[0]), "position": True}) is None
    assert track_from_json({**track_to_json(TRACKS[0]), "uri": 5}) is None
    assert track_from_json({**track_to_json(TRACKS[0]), "artist": 5}) is None

    before_artists = track_to_json(TRACKS[0])
    del before_artists["artist"]
    assert track_from_json(before_artists) is None
    assert models.AlbumCache.__tablename__ == "album_cache"
