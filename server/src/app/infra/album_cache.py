from collections.abc import Mapping
from typing import final

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.infra import models
from app.infra.db import SqlUnitOfWork
from app.services.albums import CachedTracks, Track


def track_to_json(track: Track) -> dict[str, object]:
    """Describe a track as stored JSON."""
    return {
        "id": track.id,
        "position": track.position,
        "title": track.title,
        "duration_seconds": track.duration_seconds,
        "playable": track.playable,
        "uri": track.uri,
        "artist": track.artist,
    }


def track_from_json(data: object) -> Track | None:
    """Read a stored track; None when a field is missing or has the wrong type."""
    # Entries stored before artists were read have no such key and are fetched again.
    if not isinstance(data, Mapping) or "artist" not in data:
        return None

    track_id, position, title = data.get("id"), data.get("position"), data.get("title")
    duration, playable, uri = data.get("duration_seconds"), data.get("playable"), data.get("uri")
    artist = data["artist"]
    if (
        not isinstance(track_id, str)
        or not isinstance(position, int)
        or isinstance(position, bool)
        or not isinstance(title, str)
        or not isinstance(duration, int | float)
        or isinstance(duration, bool)
        or not isinstance(playable, bool)
        or not (uri is None or isinstance(uri, str))
        or not (artist is None or isinstance(artist, str))
    ):
        return None
    return Track(track_id, position, title, float(duration), playable, uri, artist)


def entry_from_row(row: models.AlbumCache) -> CachedTracks | None:
    """Map a stored row to an entry; an unreadable row is None."""
    if not isinstance(row.tracks, list):
        return None
    tracks = tuple(track_from_json(item) for item in row.tracks)
    if any(track is None for track in tracks):
        return None
    return CachedTracks(tuple(track for track in tracks if track is not None), row.fetched_at)


@final
class SqlAlbumCache:
    """Track lists in SQLite, one transaction per call; implements `AlbumCache`."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def get(self, url: str) -> CachedTracks | None:
        """Find the entry of an album; an unreadable row counts as missing."""
        async with SqlUnitOfWork(self._sessions) as unit:
            try:
                row = await unit.session.get(models.AlbumCache, url)
            except ValueError:
                # SQLAlchemy cannot decode the stored JSON or timestamp.
                return None
            return None if row is None else entry_from_row(row)

    async def put(self, url: str, entry: CachedTracks) -> None:
        """Insert or replace the entry of an album."""
        async with SqlUnitOfWork(self._sessions) as unit:
            row = await unit.session.get(models.AlbumCache, url)
            if row is None:
                row = models.AlbumCache(url=url)
                unit.session.add(row)
            row.tracks = [track_to_json(track) for track in entry.tracks]
            row.fetched_at = entry.fetched_at
            await unit.commit()

    async def delete(self, url: str) -> None:
        """Remove the entry of an album, if any."""
        async with SqlUnitOfWork(self._sessions) as unit:
            await unit.session.execute(
                delete(models.AlbumCache).where(models.AlbumCache.url == url)
            )
            await unit.commit()
