import { PlaybackError } from '../model/playback-error';

const SDK_URL = 'https://sdk.scdn.co/spotify-player.js';
const SDK_FAILED = 'The Spotify player did not load. Check your connection and try again.';

/** How long the SDK may take to load or connect. */
export const SDK_TIMEOUT_MS = 15_000;

/** Track of the Web Playback SDK; a substitute of another market names the original. */
export interface SdkTrack {
  readonly id: string | null;
  readonly uri: string;
  readonly linked_from?: { readonly id: string | null; readonly uri: string | null };
}

/** State of the Web Playback SDK; times are in milliseconds. */
export interface SdkState {
  readonly context: { readonly uri: string | null };
  readonly paused: boolean;
  readonly position: number;
  readonly duration: number;
  readonly repeat_mode: number;
  readonly shuffle: boolean;
  readonly track_window: {
    readonly current_track: SdkTrack | null;
    readonly previous_tracks: readonly SdkTrack[];
  };
}

/** Events of the Web Playback SDK and what they carry. */
export interface SdkEvents {
  readonly ready: { readonly device_id: string };
  readonly not_ready: { readonly device_id: string };
  readonly player_state_changed: SdkState | null;
  readonly autoplay_failed: unknown;
  readonly initialization_error: { readonly message: string };
  readonly authentication_error: { readonly message: string };
  readonly account_error: { readonly message: string };
  readonly playback_error: { readonly message: string };
}

/** Player of the Web Playback SDK, limited to what the adapter uses. */
export interface SdkPlayer {
  addListener<Event extends keyof SdkEvents>(
    event: Event,
    listener: (value: SdkEvents[Event]) => void,
  ): unknown;
  connect(): Promise<boolean>;
  disconnect(): void;
  getCurrentState(): Promise<SdkState | null>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  seek(milliseconds: number): Promise<void>;
  activateElement(): Promise<void>;
}

/** Global of the Web Playback SDK. */
export interface SpotifySdk {
  readonly Player: new (options: {
    readonly name: string;
    readonly getOAuthToken: (callback: (token: string) => void) => void;
  }) => SdkPlayer;
}

declare global {
  interface Window {
    Spotify?: SpotifySdk;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

let loading: Promise<SpotifySdk> | null = null;

function load(): Promise<SpotifySdk> {
  const script = document.createElement('script');
  return new Promise<SpotifySdk>((resolve, reject) => {
    const fail = (): void => {
      script.remove();
      reject(new PlaybackError(SDK_FAILED));
    };
    const timer = setTimeout(fail, SDK_TIMEOUT_MS);
    window.onSpotifyWebPlaybackSDKReady = () => {
      clearTimeout(timer);
      if (window.Spotify === undefined) {
        fail();
      } else {
        resolve(window.Spotify);
      }
    };
    script.onerror = fail;
    script.src = SDK_URL;
    document.body.append(script);
  });
}

/** Loads the Web Playback SDK once; a failed load can be tried again. */
export async function loadSpotifySdk(): Promise<SpotifySdk> {
  if (window.Spotify !== undefined) {
    return window.Spotify;
  }
  loading ??= load().finally(() => {
    loading = null;
  });
  return loading;
}
