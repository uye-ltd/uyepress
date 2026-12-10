import { createStore, useStore } from 'zustand';
import type { StoreApi } from 'zustand';

import { firstPlayable, nearestPlayable } from './album';
import type { Album, AlbumService, AlbumTrack } from './album';
import type { PlaybackAdapter, PlaybackSession, StartContext } from './playback-adapter';
import { PlaybackError } from './playback-error';
import type { PlaybackSignIn } from './sign-in';

export interface PlaybackState {
  readonly album: Album | null;
  readonly trackId: string | null;
  readonly status: 'stopped' | 'starting' | 'playing' | 'paused';
  readonly position: number;
  /** Seconds; 0 when unknown. */
  readonly duration: number;
  /** Why playback stopped, or null. */
  readonly error: unknown;
}

const IDLE: PlaybackState = {
  album: null,
  trackId: null,
  status: 'stopped',
  position: 0,
  duration: 0,
  error: null,
};

/** Plays one album at a time. Commands name the album, and load it when another one is loaded. */
export interface AlbumPlayback {
  readonly state: Pick<StoreApi<PlaybackState>, 'getState' | 'getInitialState' | 'subscribe'>;
  /** Sign-in that albums of `service` need, if any. */
  signIn(service: AlbumService): PlaybackSignIn | undefined;
  /** Starts a track, or pauses and resumes it when it is the current one. */
  play(album: Album, trackId: string): void;
  /** Pauses or resumes the current track; starts the first one when there is none. */
  toggle(album: Album): void;
  /** Starts the next (`1`) or previous (`-1`) playable track. */
  skip(album: Album, direction: 1 | -1): void;
  seek(album: Album, seconds: number): void;
  /** Stops and unloads the album. */
  stop(): void;
  /** Stops and frees the services; the player can still start again. */
  release(): void;
}

/** Creates a stopped player over the adapters of the services that can play. */
export function createAlbumPlayback(adapters: readonly PlaybackAdapter[]): AlbumPlayback {
  const store = createStore<PlaybackState>()(() => IDLE);
  let session: PlaybackSession | null = null;
  // Every start and stop takes a new number; a start that lost its number must stay silent.
  let generation = 0;

  const release = (): void => {
    generation += 1;
    const ended = session;
    session = null;
    ended?.stop();
  };
  const guard = (): (() => boolean) => {
    const started = generation;
    return () => started === generation;
  };
  const fail = (error: unknown): void => {
    release();
    store.setState({ status: 'stopped', error });
  };
  /** Runs a command; its failure ends playback unless something else started meanwhile. */
  const run = (command: Promise<void> | undefined): void => {
    const current = guard();
    command?.catch((error: unknown) => {
      if (current()) {
        fail(error);
      }
    });
  };

  const createContext = (album: Album, position: number): StartContext => {
    const current = guard();
    const whenCurrent =
      <Args extends readonly unknown[]>(report: (...args: Args) => void) =>
      (...args: Args): void => {
        if (current()) {
          report(...args);
        }
      };
    return {
      current,
      attach: (attached) => {
        if (!current()) {
          attached.stop();
          return;
        }
        session = attached;
        const sought = store.getState().position;
        if (sought !== position) {
          run(attached.seek(sought));
        }
      },
      onProgress: whenCurrent((progress) => {
        store.setState({
          status: progress.playing ? 'playing' : 'paused',
          position: progress.position,
          duration: progress.duration,
        });
      }),
      onTrack: whenCurrent((trackId) => {
        const track = album.tracks.find((candidate) => candidate.id === trackId);
        if (track !== undefined && trackId !== store.getState().trackId) {
          store.setState({ trackId, position: 0, duration: track.duration_seconds });
        }
      }),
      onEnd: whenCurrent(() => {
        const playing = album.tracks.find((track) => track.id === store.getState().trackId);
        const next = nearestPlayable(album, playing ?? { id: '', position: 0 }, 1);
        if (next === undefined) {
          release();
          store.setState({ status: 'stopped', position: 0 });
        } else {
          start(album, next);
        }
      }),
      onError: whenCurrent(fail),
    };
  };

  function start(album: Album, track: AlbumTrack, position = 0): void {
    release();
    load(album, track, position);
    store.setState({ status: 'starting' });
    const adapter = adapters.find((candidate) => candidate.service === album.service);
    if (adapter === undefined) {
      fail(new PlaybackError('This service cannot be played yet.'));
      return;
    }
    run(adapter.start({ album, track, position }, createContext(album, position)));
  }

  function load(album: Album, track: AlbumTrack, position: number): void {
    store.setState({
      album,
      trackId: track.id,
      status: 'stopped',
      position,
      duration: track.duration_seconds,
      error: null,
    });
  }

  /** The loaded track of `album`, or the one that would play first. */
  const currentTrack = (album: Album): AlbumTrack | undefined => {
    const state = store.getState();
    const loaded =
      state.album?.url === album.url
        ? album.tracks.find((track) => track.id === state.trackId)
        : undefined;
    return loaded ?? firstPlayable(album);
  };

  const startCurrent = (album: Album, position: number): void => {
    const track = currentTrack(album);
    if (track !== undefined) {
      start(album, track, position);
    }
  };

  const toggle = (album: Album): void => {
    const { status, position, album: loaded } = store.getState();
    if (loaded?.url !== album.url) {
      startCurrent(album, 0);
    } else if (status === 'stopped') {
      startCurrent(album, position);
    } else if (status === 'starting') {
      release();
      store.setState({ status: 'stopped' });
    } else {
      run(session?.setPlaying(status === 'paused'));
    }
  };

  return {
    state: store,
    signIn: (service) => adapters.find((adapter) => adapter.service === service)?.signIn,
    play: (album, trackId) => {
      const state = store.getState();
      if (state.album?.url === album.url && state.trackId === trackId) {
        toggle(album);
        return;
      }
      const track = album.tracks.find((candidate) => candidate.id === trackId);
      if (track?.playable === true) {
        start(album, track);
      }
    },
    toggle,
    skip: (album, direction) => {
      const state = store.getState();
      // A refreshed copy of the album may not list the track that plays; the loaded album does.
      const playing =
        state.album?.url === album.url
          ? state.album.tracks.find((candidate) => candidate.id === state.trackId)
          : undefined;
      const from = playing ?? currentTrack(album);
      const track = from === undefined ? undefined : nearestPlayable(album, from, direction);
      if (track !== undefined) {
        start(album, track);
      }
    },
    seek: (album, seconds) => {
      const track = currentTrack(album);
      if (store.getState().album?.url !== album.url && track !== undefined) {
        release();
        load(album, track, seconds);
        return;
      }
      store.setState({ position: seconds });
      run(session?.seek(seconds));
    },
    stop: () => {
      release();
      store.setState(IDLE);
    },
    release: () => {
      release();
      store.setState(IDLE);
      for (const adapter of adapters) {
        adapter.release();
      }
    },
  };
}

/** Selects a part of the playback state; the component renders only when it changes. */
export function usePlaybackState<T>(
  playback: AlbumPlayback,
  select: (state: PlaybackState) => T,
): T {
  return useStore(playback.state, select);
}
