import type { PlaybackRequest, PlaybackSession, StartContext } from '../model/playback-adapter';
import { PlaybackError } from '../model/playback-error';

import type { SdkPlayer, SdkState } from './spotify-sdk';
import { createAlbumTracker } from './spotify-tracker';
import type { Reading } from './spotify-tracker';

const POLL_MS = 1000;
/** How long Spotify may take to play after it accepted the start. */
const START_TIMEOUT_MS = 10_000;

const NOT_STARTED = 'Spotify did not start the track. Press Play to try again.';
const LEFT_ALBUM = 'Spotify switched to a track outside this album.';
const OTHER_DEVICE = 'Spotify continued on another device. Press Play to listen here.';

/** One album playing on the device, from a start to the next one. */
export interface SpotifyPlayback {
  readonly session: PlaybackSession;
  /** Where to start, in milliseconds; a seek before the start moves it. */
  readonly position: () => number;
  readonly started: () => boolean;
  /** Takes a state of the SDK; null when another device plays. */
  readonly onState: (state: SdkState | null) => void;
  readonly fail: (error: PlaybackError) => void;
  /** Spotify accepted the start, and must play soon. */
  readonly expect: () => void;
}

/** Turns the states of `player` into reports about the requested album. */
export function createSpotifyPlayback(
  player: SdkPlayer,
  { album, track, position }: PlaybackRequest,
  context: StartContext,
  callbacks: {
    /** Silences the device. */
    readonly onStop: () => void;
    readonly onStarted: (state: SdkState) => void;
  },
): SpotifyPlayback {
  const tracker = createAlbumTracker(album, track);
  let target = Math.round(position * 1000);
  /** Whether Spotify has been told to start, so that a seek has to follow. */
  let sent = false;
  let sought = false;
  let started = false;
  let stopped = false;
  let poll: ReturnType<typeof setInterval> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;

  const fail = (error: unknown): void => {
    context.onError(error);
  };
  const refresh = async (settled = false): Promise<void> => {
    const state = await player.getCurrentState().catch(() => null);
    if (state !== null) {
      read(state, settled);
    }
  };
  const setPolling = (active: boolean): void => {
    if (!active) {
      clearInterval(poll);
      poll = undefined;
    } else {
      // The SDK reports changes only, not the time that passes.
      poll ??= setInterval(() => void refresh(), POLL_MS);
    }
  };

  const begin = (state: SdkState): void => {
    started = true;
    clearTimeout(timeout);
    callbacks.onStarted(state);
    if (sought) {
      player.seek(target).catch(fail);
    }
  };

  function report(state: SdkState, reading: Extract<Reading, { kind: 'track' }>): void {
    if (reading.started) {
      begin(state);
    }
    context.onTrack(reading.track.id);
    context.onProgress({
      playing: !state.paused,
      position: (reading.started && sought ? target : state.position) / 1000,
      duration: state.duration / 1000,
    });
    setPolling(!state.paused);
  }

  function read(state: SdkState, settled: boolean): void {
    if (stopped) {
      return;
    }
    const reading = tracker.read(state, settled);
    if (reading.kind === 'ended') {
      context.onEnd();
    } else if (reading.kind === 'left') {
      fail(new PlaybackError(LEFT_ALBUM));
    } else if (reading.kind === 'track') {
      report(state, reading);
    }
  }

  return {
    session: {
      setPlaying: async (playing) => {
        tracker.setPaused(!playing);
        if (playing) {
          player.activateElement().catch(() => undefined);
          await player.resume();
        } else {
          await player.pause();
        }
      },
      seek: async (seconds) => {
        target = Math.round(seconds * 1000);
        if (started) {
          await player.seek(target);
        } else {
          sought = sent;
        }
      },
      stop: () => {
        stopped = true;
        setPolling(false);
        clearTimeout(timeout);
        callbacks.onStop();
      },
    },
    position: () => {
      sent = true;
      return target;
    },
    started: () => started,
    onState: (state) => {
      if (state !== null) {
        read(state, false);
      } else if (started) {
        fail(new PlaybackError(OTHER_DEVICE));
      }
    },
    fail,
    expect: () => {
      if (started || stopped) {
        return;
      }
      timeout = setTimeout(() => {
        void refresh(true).then(() => {
          if (!started && !stopped) {
            fail(new PlaybackError(NOT_STARTED));
          }
        });
      }, START_TIMEOUT_MS);
    },
  };
}
