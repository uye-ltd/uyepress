import { nearestPlayable } from '../model/album';
import type { Album, AlbumTrack } from '../model/album';

import type { SdkState, SdkTrack } from './spotify-sdk';

/** How close to its end a track must have come for a rewind to count as the end. */
const END_MARGIN_MS = 3000;

/** What a state of the SDK means for the album. */
export type Reading =
  /** The requested track has not started yet. */
  | { readonly kind: 'waiting' }
  | { readonly kind: 'track'; readonly track: AlbumTrack; readonly started: boolean }
  /** The last track of the album is over. */
  | { readonly kind: 'ended' }
  /** Spotify left the album before its end. */
  | { readonly kind: 'left' };

export interface AlbumTracker {
  /** Reads a state; `settled` accepts any track of the album as the started one. */
  read(state: SdkState, settled?: boolean): Reading;
  /** Records that the user paused or resumed, which is never the end. */
  setPaused(paused: boolean): void;
}

const isSame = (track: AlbumTrack, played: SdkTrack): boolean =>
  [played.id, played.linked_from?.id].includes(track.id) ||
  (track.uri !== null && [played.uri, played.linked_from?.uri].includes(track.uri));

/** Follows Spotify through an album; the SDK itself reports neither tracks nor the end. */
export function createAlbumTracker(album: Album, requested: AlbumTrack): AlbumTracker {
  /** Tracks that Spotify replaced without naming the original. */
  const substitutes = new Map<string, AlbumTrack>();
  let current: AlbumTrack | null = null;
  let last = { uri: '', position: 0, duration: 0, at: 0, paused: true };
  let pausedByUser = false;

  const next = (): AlbumTrack | undefined =>
    current === null ? requested : nearestPlayable(album, current.id, 1);

  const identify = ({ context, track_window: { current_track: played } }: SdkState) => {
    if (played === null) {
      return undefined;
    }
    const known =
      album.tracks.find((track) => isSame(track, played)) ?? substitutes.get(played.uri);
    const substituted = known ?? (context.uri === album.uri ? next() : undefined);
    if (known === undefined && substituted !== undefined) {
      substitutes.set(played.uri, substituted);
    }
    return substituted;
  };

  /** A finished album is paused and rewound, with the last track among the previous ones. */
  const isOver = (state: SdkState): boolean => {
    if (!state.paused || state.position !== 0 || pausedByUser || next() !== undefined) {
      return false;
    }
    const position = last.position + (last.paused ? 0 : Date.now() - last.at);
    return (
      last.duration - position <= END_MARGIN_MS ||
      state.track_window.previous_tracks.some(({ uri }) => uri === last.uri)
    );
  };

  const follow = (state: SdkState, track: AlbumTrack): Reading => {
    const started = current === null;
    if (last.paused && !state.paused) {
      pausedByUser = false;
    }
    current = track;
    last = {
      uri: state.track_window.current_track?.uri ?? '',
      position: state.position,
      duration: state.duration,
      at: Date.now(),
      paused: state.paused,
    };
    return { kind: 'track', track, started };
  };

  const begin = (state: SdkState, settled: boolean): Reading => {
    const track = identify(state);
    const isStart = !state.paused && (settled || track?.id === requested.id);
    return isStart && track !== undefined ? follow(state, track) : { kind: 'waiting' };
  };

  return {
    read: (state, settled = false) => {
      if (current === null) {
        return begin(state, settled);
      }
      if (isOver(state)) {
        return { kind: 'ended' };
      }
      const track = identify(state);
      if (track === undefined) {
        return { kind: next() === undefined ? 'ended' : 'left' };
      }
      return follow(state, track);
    },
    setPaused: (paused) => {
      pausedByUser = paused;
    },
  };
}
