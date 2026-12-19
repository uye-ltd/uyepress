import { getPlaybackErrorMessage, PlaybackError } from '../model/playback-error';
import type { SpotifySession } from '../model/spotify-session';

import { SDK_TIMEOUT_MS } from './spotify-sdk';
import type { SdkPlayer, SdkState, SpotifySdk } from './spotify-sdk';

export const PREMIUM_REQUIRED = 'Spotify Premium is required.';
export const SIGN_IN_REJECTED = 'Spotify did not accept the sign-in. Connect again.';

const NO_DEVICE = 'The Spotify player did not start. Try again.';
const DEVICE_LOST = 'The Spotify player lost its connection. Press Play to try again.';
const UNSUPPORTED = 'This browser cannot play Spotify.';
const BLOCKED = 'The browser blocked playback. Press Play to start.';
const TRACK_FAILED = 'Spotify could not play this track. Try another one.';
/** The SDK reports this when a pause finds nothing to pause. */
const NOTHING_LOADED = /no list was loaded/i;

/** This browser as a Spotify device. */
export interface SpotifyDevice {
  readonly player: SdkPlayer;
  /** Resolves to the device ID. */
  readonly ready: Promise<string>;
  readonly readyAt: number;
  readonly close: () => void;
}

/** Connects this browser to Spotify as a device. */
export function connectSpotifyDevice(
  sdk: SpotifySdk,
  session: Pick<SpotifySession, 'accessToken' | 'end'>,
  events: {
    readonly onConnectionEvent: (event: 'ready' | 'not_ready') => void;
    readonly onState: (state: SdkState | null) => void;
    /** The track failed; the device is still usable. */
    readonly onTrackError: (error: PlaybackError) => void;
    /** The device is no longer usable. */
    readonly onLost: (error: PlaybackError) => void;
  },
): SpotifyDevice {
  const { promise: ready, resolve, reject } = Promise.withResolvers<string>();
  // A device closed while nobody waits for it is not an unhandled failure.
  ready.catch(() => undefined);
  let closed = false;
  let readyAt = 0;
  let tokenProblem: string | null = null;

  const player = new sdk.Player({
    name: 'uyepress',
    getOAuthToken: (callback) => {
      session.accessToken().then(callback, (error: unknown) => {
        tokenProblem = getPlaybackErrorMessage(error);
        callback('');
      });
    },
  });
  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    clearTimeout(timer);
    reject(new PlaybackError(DEVICE_LOST));
    player.disconnect();
  };
  const lose = (message: string): void => {
    if (!closed) {
      const error = new PlaybackError(message);
      reject(error);
      close();
      events.onLost(error);
    }
  };
  const timer = setTimeout(() => {
    lose(NO_DEVICE);
  }, SDK_TIMEOUT_MS);

  player.addListener('ready', ({ device_id }) => {
    if (closed) return;
    readyAt = Date.now();
    events.onConnectionEvent('ready');
    clearTimeout(timer);
    resolve(device_id);
  });
  player.addListener('not_ready', () => {
    if (closed) return;
    events.onConnectionEvent('not_ready');
    lose(DEVICE_LOST);
  });
  player.addListener('initialization_error', () => {
    lose(UNSUPPORTED);
  });
  player.addListener('account_error', () => {
    lose(PREMIUM_REQUIRED);
  });
  player.addListener('authentication_error', () => {
    const rejected = tokenProblem === null && !closed;
    lose(tokenProblem ?? SIGN_IN_REJECTED);
    if (rejected) {
      session.end(SIGN_IN_REJECTED);
    }
  });
  player.addListener('autoplay_failed', () => {
    if (!closed) events.onTrackError(new PlaybackError(BLOCKED));
  });
  player.addListener('playback_error', ({ message }) => {
    if (!closed && !NOTHING_LOADED.test(message)) {
      events.onTrackError(new PlaybackError(TRACK_FAILED));
    }
  });
  player.addListener('player_state_changed', (state) => {
    if (!closed) {
      events.onState(state);
    }
  });
  player.connect().then(
    (connected) => {
      if (!connected) {
        lose(NO_DEVICE);
      }
    },
    () => {
      lose(NO_DEVICE);
    },
  );
  return {
    player,
    ready,
    get readyAt() {
      return readyAt;
    },
    close,
  };
}
