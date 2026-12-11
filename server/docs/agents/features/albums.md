# Album player

Read alongside the layer guides when changing album track lists or Bandcamp streams. The server never proxies audio: it lists tracks, resolves Bandcamp streams, and publishes the Spotify client ID. Complete track lists are stored in SQLite; stream URLs are only remembered in memory.

## Modules

| Module | Holds |
| --- | --- |
| `src/app/services/albums.py` | `AlbumService`, `Track`, the `AlbumCache`, `SpotifyAlbums`, and `BandcampAlbums` ports, their errors, and the URL rules |
| `src/app/infra/albums.py` | `SpotifyClient`, `BandcampClient` (with its in-memory stream store), and `open_album_sources()` |
| `src/app/infra/album_cache.py` | `SqlAlbumCache`: the `album_cache` table (revision 0005) |
| `src/app/api/v1/albums.py` | Routes |

## Rules

- `parse_album_url` accepts only `https://open.spotify.com/album/<id>` (with an optional `/intl-xx/`) and `https://<label>.bandcamp.com/album/<slug>`, without userinfo or another port, and rebuilds the URL that is requested. Every Bandcamp redirect passes the same check before it is followed. Spotify redirects are not followed.
- Each exchange is limited to 20 seconds and 4 MB.
- Spotify uses the `UYEPRESS_DEADWAX__SPOTIFY_*` credentials; the token stays in memory until a minute before it expires. Pages are requested by offset, never through `next`. No `market` is sent, so `is_playable` is normally absent and a track counts as playable unless Spotify restricts it.
- A Bandcamp track is playable when its `mp3-128` URL is https on `*.bcbits.com`. These URLs expire, so the track list leaves them out and `stream_url` takes them from the in-memory store or reloads the page.
- `Track.artist` is the Spotify artist names joined by `, `, or the Bandcamp `trackinfo` artist, which is null on ordinary albums. On Bandcamp compilations the title also starts with `<artist> - `; the server keeps it and the client drops it where it shows the artist.
- Stored track lists (`album_cache`: canonical URL, tracks JSON, `fetched_at`) hold only complete albums: at least one track, every track playable. `AlbumService.tracks(url, refresh=False)`:
  - An entry younger than 30 days is returned without a request, also without Spotify credentials.
  - An older entry is returned at once and refreshed by a background fetch. If the fetch fails, the entry stays; `AlbumNotFoundError` deletes it.
  - A missing entry, or `refresh=True`, fetches, stores, and returns. With `refresh=True` errors reach the caller and the old entry stays (not found deletes it).
  - An incomplete result is returned but never stored, and deletes an existing entry. Errors are never stored.
  - Requests for one URL share one fetch (a task per URL; a cancelled caller does not cancel it). `AlbumService.aclose()` cancels the running fetches on shutdown, and failures of a fetch are logged (`album_fetch_failed`).
  - A failing cache database is logged (`album_cache_failed`) and treated as a miss or a skipped write; an unreadable row is a miss, and so is one stored before tracks had an `artist` key.
- Bandcamp stream URLs carry `ts`, the Unix time they stop working: it is exactly 24 hours after the page load (checked against the clock). One page load fills `BandcampClient`'s in-memory store (64 albums, least recently used first) for every track, whether it came from `tracks` or `stream_url`. A URL is kept until 10 minutes before `ts`; without a `ts` in the next 48 hours it is kept for 5 minutes only. Streams are never written to the database or the logs. `stream_url(..., refresh=True)` loads the page again. The stream route keeps `Cache-Control: no-store`.
- `GET /api/v1/albums/tracks` and `.../stream` take `refresh` (default false).
- The client ID is sent to the browser deliberately (`DeadwaxSettings.public_spotify_client_id`); the secret never is.

| Problem type | Status | Cause |
| --- | --- | --- |
| `unsupported-album-url` | 422 | The URL or a redirect target is not an album page; a stream was asked for a Spotify album |
| `spotify-not-configured` | 503 | The Spotify client ID or secret is missing |
| `album-not-found` | 404 | The service has no such album |
| `track-not-playable` | 404 | The track is missing or has no stream |
| `album-service-unavailable` | 502 | The service is unreachable, refuses the request, or answers unexpectedly |
