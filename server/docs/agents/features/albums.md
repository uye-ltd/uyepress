# Album player

Read alongside the layer guides when changing album track lists or Bandcamp streams. The server never proxies audio: it lists tracks, resolves Bandcamp streams, and publishes the Spotify client ID.

## Modules

| Module | Holds |
| --- | --- |
| `src/app/services/albums.py` | `AlbumService`, `Track`, the `SpotifyAlbums` and `BandcampAlbums` ports, their errors, and the URL rules |
| `src/app/infra/albums.py` | `SpotifyClient`, `BandcampClient`, and `open_album_sources()` |
| `src/app/api/v1/albums.py` | Routes |

## Rules

- `parse_album_url` accepts only `https://open.spotify.com/album/<id>` (with an optional `/intl-xx/`) and `https://<label>.bandcamp.com/album/<slug>`, without userinfo or another port, and rebuilds the URL that is requested. Every Bandcamp redirect passes the same check before it is followed. Spotify redirects are not followed.
- Each exchange is limited to 20 seconds and 4 MB.
- Spotify uses the `UYEPRESS_DEADWAX__SPOTIFY_*` credentials; the token stays in memory until a minute before it expires. Pages are requested by offset, never through `next`. No `market` is sent, so `is_playable` is normally absent and a track counts as playable unless Spotify restricts it.
- A Bandcamp track is playable when its `mp3-128` URL is https on `*.bcbits.com`. These URLs expire, so the track list leaves them out and `stream_url` reloads the page.
- The client ID is sent to the browser deliberately (`DeadwaxSettings.public_spotify_client_id`); the secret never is.

| Problem type | Status | Cause |
| --- | --- | --- |
| `unsupported-album-url` | 422 | The URL or a redirect target is not an album page; a stream was asked for a Spotify album |
| `spotify-not-configured` | 503 | The Spotify client ID or secret is missing |
| `album-not-found` | 404 | The service has no such album |
| `track-not-playable` | 404 | The track is missing or has no stream |
| `album-service-unavailable` | 502 | The service is unreachable, refuses the request, or answers unexpectedly |
