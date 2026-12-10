from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.api.dependencies.albums import get_album_service
from app.api.dependencies.config import get_config
from app.api.errors import problem_responses
from app.api.v1.schemas import AlbumTracks, SpotifyClient, TrackStream
from app.config import Settings
from app.services.albums import AlbumService

router = APIRouter(prefix="/albums", tags=["albums"])

Albums = Annotated[AlbumService, Depends(get_album_service)]
AlbumUrl = Annotated[str, Query(max_length=2048, description="Spotify or Bandcamp album page")]
Refresh = Annotated[bool, Query(description="Skip the stored answer and ask the service again")]


@router.get("/tracks", name="tracks", responses=problem_responses(404, 502))
async def list_tracks(url: AlbumUrl, albums: Albums, refresh: Refresh = False) -> AlbumTracks:
    """List the tracks of a Spotify or Bandcamp album; a complete list is stored for 30 days."""
    return AlbumTracks.of(await albums.tracks(url, refresh=refresh))


@router.get("/tracks/{track_id}/stream", name="stream", responses=problem_responses(404, 502))
async def stream(
    track_id: str,
    url: AlbumUrl,
    albums: Albums,
    response: Response,
    refresh: Refresh = False,
) -> TrackStream:
    """Return an audio URL of a Bandcamp track; it expires, so ask right before playing."""
    response.headers["Cache-Control"] = "no-store"
    return TrackStream(url=await albums.stream_url(url, track_id, refresh=refresh))


@router.get("/spotify-client", name="spotify-client")
async def spotify_client(config: Annotated[Settings, Depends(get_config)]) -> SpotifyClient:
    """Return the public client ID for Spotify sign-in with PKCE."""
    return SpotifyClient(client_id=config.deadwax.public_spotify_client_id)
