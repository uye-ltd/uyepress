import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';

import type { SpotifySession } from '@/entities/playback';
import { createSpotifySession } from '@/entities/playback';
import type { SdkEvents, SdkPlayer, SdkState } from '@/entities/playback/lib/spotify-sdk';
import { TOKEN_KEY, writeToken } from '@/entities/playback/lib/spotify-token';

import { makeAlbum } from './album';
import { server } from './msw';

const PLAY_URL = 'https://api.spotify.com/v1/me/player/play';

/** Spotify album of "One" to "Four" with the URIs playback needs; "Two" cannot be played. */
export function makeSpotifyAlbum() {
  const album = makeAlbum('spotify');
  return {
    ...album,
    uri: 'spotify:album:a',
    tracks: album.tracks.map((track) => ({ ...track, uri: `spotify:track:${track.id}` })),
  };
}

/** Puts a token in storage and creates the session that uses it. */
export function createSignedInSession(
  token: Partial<{ access: string; refresh: string; expiresAt: number }> = {},
): SpotifySession {
  writeToken({
    access: 'access-1',
    refresh: 'refresh-1',
    expiresAt: Date.now() + 3_600_000,
    ...token,
  });
  return createSpotifySession({ spotifyClientId: () => Promise.resolve('client') });
}

/** Implements the Web Locks of `navigator`, which happy-dom lacks; returns the spied `request`. */
export function stubLocks() {
  let queue: Promise<unknown> = Promise.resolve();
  const request = vi.fn((_: string, task: () => Promise<unknown>): Promise<unknown> => {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  });
  vi.spyOn(navigator, 'locks', 'get').mockReturnValue({ request } as unknown as LockManager);
  return request;
}

/** Forgets every Spotify token and sign-in. */
export function resetSpotify(): void {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.clear();
}

/** State of the SDK in which `trackId` plays. */
export function makeSdkState(
  trackId: string,
  overrides: Partial<Omit<SdkState, 'track_window'>> & Partial<SdkState['track_window']> = {},
): SdkState {
  const {
    current_track = { id: trackId, uri: `spotify:track:${trackId}` },
    previous_tracks = [],
    ...state
  } = overrides;
  return {
    context: { uri: 'spotify:album:a' },
    paused: false,
    position: 0,
    duration: 100_000,
    repeat_mode: 0,
    shuffle: false,
    ...state,
    track_window: { current_track, previous_tracks },
  };
}

/** Stand-in for the player of the Web Playback SDK. */
export class FakeSdkPlayer implements SdkPlayer {
  readonly options: ConstructorParameters<NonNullable<Window['Spotify']>['Player']>[0];
  state: SdkState | null = null;
  private readonly listeners = new Map<string, ((value: never) => void)[]>();

  constructor(options: FakeSdkPlayer['options']) {
    this.options = options;
    fakePlayers.push(this);
  }

  addListener(event: string, listener: (value: never) => void): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }

  /** Reports an event to the code under test. */
  emit<Event extends keyof SdkEvents>(event: Event, value: SdkEvents[Event]): void {
    if (event === 'player_state_changed') {
      this.state = value as SdkState | null;
    }
    for (const listener of this.listeners.get(event) ?? []) {
      listener(value as never);
    }
  }

  private readonly change = (changes: Partial<SdkState>): Promise<void> => {
    if (this.state !== null) {
      this.emit('player_state_changed', { ...this.state, ...changes });
    }
    return Promise.resolve();
  };

  connect = vi.fn((): Promise<boolean> => {
    queueMicrotask(() => {
      this.emit('ready', { device_id: `device-${String(fakePlayers.indexOf(this) + 1)}` });
    });
    return Promise.resolve(true);
  });
  disconnect = vi.fn<() => void>();
  getCurrentState = vi.fn(() => Promise.resolve(this.state));
  pause = vi.fn(() => this.change({ paused: true }));
  resume = vi.fn(() => this.change({ paused: false }));
  seek = vi.fn((position: number) => this.change({ position }));
  activateElement = vi.fn(() => Promise.resolve());
}

/** Players the code under test created, oldest first. */
export const fakePlayers: FakeSdkPlayer[] = [];

/** Installs the fake SDK; `Player` can stand in for the player. */
export function installFakeSdk(Player: typeof FakeSdkPlayer = FakeSdkPlayer): void {
  fakePlayers.length = 0;
  vi.stubGlobal('Spotify', { Player });
}

/** The newest fake player. */
export function lastPlayer(): FakeSdkPlayer {
  const player = fakePlayers.at(-1);
  if (player === undefined) {
    throw new Error('No Spotify player was created');
  }
  return player;
}

/** A start that reached the Web API. */
export interface PlayCall {
  readonly device: string | null;
  readonly token: string | null;
  readonly body: {
    readonly context_uri: string;
    readonly offset: { readonly uri: string };
    readonly position_ms: number;
  };
}

/** Answers starts with `answers` in order, then with success, which makes the fake player play. */
export function stubPlay(answers: (() => Response | Promise<Response>)[] = []): PlayCall[] {
  const calls: PlayCall[] = [];
  server.use(
    http.put(PLAY_URL, async ({ request }) => {
      const body = (await request.json()) as PlayCall['body'];
      const answer = answers[calls.length];
      calls.push({
        device: new URL(request.url).searchParams.get('device_id'),
        token: request.headers.get('Authorization'),
        body,
      });
      const response = (await answer?.()) ?? new HttpResponse(null, { status: 204 });
      if (response.ok) {
        const id = body.offset.uri.replace('spotify:track:', '');
        lastPlayer().emit('player_state_changed', makeSdkState(id, { position: body.position_ms }));
      }
      return response;
    }),
  );
  return calls;
}

/** Refusal of the Web API. */
export function refusal(status: number, reason?: string, headers?: Record<string, string>) {
  return () =>
    HttpResponse.json(
      { error: { status, message: 'x', reason } },
      { status, headers: headers ?? {} },
    );
}
