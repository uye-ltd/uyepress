import type { AlbumTrack } from '@/entities/playback';

/** How the player names a track. */
export interface TrackName {
  readonly title: string;
  /** Null when the artist is not shown. */
  readonly artist: string | null;
  /** The artist and the title in one line. */
  readonly full: string;
}

/** Drops the artist that Bandcamp puts before the title of a compilation track. */
function stripArtist(title: string, artist: string): string {
  const prefix = `${artist} - `;
  return title.startsWith(prefix) ? title.slice(prefix.length) : title;
}

/** Names a track, with its artist if asked to and the service knows it. */
export function nameTrack(track: AlbumTrack, showArtist: boolean): TrackName {
  if (!showArtist || track.artist === null) {
    return { title: track.title, artist: null, full: track.title };
  }
  const title = stripArtist(track.title, track.artist);
  return { title, artist: track.artist, full: `${track.artist} – ${title}` };
}
