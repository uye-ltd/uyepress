import type { Album, AlbumService, AlbumTrack } from './album';
import type { PlaybackSignIn } from './sign-in';

/** What a service plays at the moment. */
export interface PlaybackProgress {
  readonly playing: boolean;
  /** Seconds from the start of the track. */
  readonly position: number;
  /** Seconds; 0 when unknown. */
  readonly duration: number;
}

/** A track to start, in the album it continues through. */
export interface PlaybackRequest {
  readonly album: Album;
  readonly track: AlbumTrack;
  /** Seconds from the start of the track. */
  readonly position: number;
}

/** A track that plays, or is starting, on a service. */
export interface PlaybackSession {
  readonly setPlaying: (playing: boolean) => Promise<void>;
  readonly seek: (seconds: number) => Promise<void>;
  /** Silences the service at once and releases the track. */
  readonly stop: () => void;
}

/** One attempt to start a track. Reports made after it is superseded are ignored. */
export interface StartContext {
  /** False once another track started or playback stopped; check it after every wait. */
  readonly current: () => boolean;
  /** Hands over the session as soon as there is something to stop, even before it plays. */
  readonly attach: (session: PlaybackSession) => void;
  readonly onProgress: (progress: PlaybackProgress) => void;
  /** The service moved to another track of the album by itself. */
  readonly onTrack: (trackId: string) => void;
  /** The track ended and the service will not start another by itself. */
  readonly onEnd: () => void;
  readonly onError: (error: unknown) => void;
}

/** Port that plays the albums of one service. */
export interface PlaybackAdapter {
  readonly service: AlbumService;
  /** Present when the service plays only for a signed-in user. */
  readonly signIn?: PlaybackSignIn;
  /**
   * Starts a track; rejects when it cannot play. Called synchronously in the click that caused it,
   * unless the previous track ended.
   */
  readonly start: (request: PlaybackRequest, context: StartContext) => Promise<void>;
  /** Frees what is kept between tracks; the adapter can start again afterwards. */
  readonly release: () => void;
}
