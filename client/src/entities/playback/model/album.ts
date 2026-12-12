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

/**
 * Returns the playable track nearest to `from`, after it (`1`) or before it (`-1`). A `from` that
 * the album no longer lists, because it was refreshed, counts by its position.
 */
export function nearestPlayable(
  album: Album,
  from: Pick<AlbumTrack, 'id' | 'position'>,
  direction: 1 | -1,
): AlbumTrack | undefined {
  const index = album.tracks.findIndex((track) => track.id === from.id);
  if (index === -1) {
    return direction === 1
      ? album.tracks.find((track) => track.playable && track.position > from.position)
      : album.tracks.findLast((track) => track.playable && track.position < from.position);
  }
  return direction === 1
    ? album.tracks.slice(index + 1).find((track) => track.playable)
    : album.tracks.slice(0, index).findLast((track) => track.playable);
}
