import type { AlbumSource, AlbumTrack, AlbumTracks } from '@/shared/api';

export type { AlbumTrack };

/** Streaming service that plays albums. */
export type AlbumService = AlbumSource;

/** An album of a streaming service: the URL it was read by and its tracks in order. */
export type Album = AlbumTracks;

/** Returns the first playable track of `album`. */
export function firstPlayable(album: Album): AlbumTrack | undefined {
  return album.tracks.find((track) => track.playable);
}

/** Returns the playable track nearest to `trackId`, after it (`1`) or before it (`-1`). */
export function nearestPlayable(
  album: Album,
  trackId: string,
  direction: 1 | -1,
): AlbumTrack | undefined {
  const index = album.tracks.findIndex((track) => track.id === trackId);
  return direction === 1
    ? album.tracks.slice(index + 1).find((track) => track.playable)
    : album.tracks.slice(0, Math.max(index, 0)).findLast((track) => track.playable);
}
