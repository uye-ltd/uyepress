import type { Album } from './album';

/** Port for reading albums of streaming services. */
export interface AlbumRepository {
  /** Lists the tracks of the album at `url`, which becomes the album's `url`. */
  tracks(url: string): Promise<Album>;
  /** Returns a fresh audio URL of a Bandcamp track; it expires, so it must never be kept. */
  streamUrl(albumUrl: string, trackId: string): Promise<string>;
  /** Returns the public ID of the Spotify app, or null when the server has none. */
  spotifyClientId(): Promise<string | null>;
}
