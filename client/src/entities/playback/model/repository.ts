import type { Album } from './album';

/** How to read from the server. */
export interface ReadOptions {
  /** Skips what the server stored and asks the streaming service again. */
  readonly refresh?: boolean;
}

/** Port for reading albums of streaming services. */
export interface AlbumRepository {
  /**
   * Lists the tracks of the album at `url`, which becomes the album's `url`. The server may answer
   * from its stored copy; `refresh` asks the service again.
   */
  tracks(url: string, options?: ReadOptions): Promise<Album>;
  /**
   * Returns an audio URL of a Bandcamp track. It expires, so never keep it; `refresh` skips the
   * URL the server remembers, for one that stopped working.
   */
  streamUrl(albumUrl: string, trackId: string, options?: ReadOptions): Promise<string>;
  /** Returns the public ID of the Spotify app, or null when the server has none. */
  spotifyClientId(): Promise<string | null>;
}
