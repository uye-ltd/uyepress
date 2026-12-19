import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAlbumPlayback, createSpotifyAdapter, PlaybackError } from '@/entities/playback';
import { server } from '@tests/support';
import { describePlaybackAdapterContract, makeContext } from '@tests/support/playback';
import {
  createSignedInSession,
  fakePlayers,
  FakeSdkPlayer,
  installFakeSdk,
  lastPlayer,
  makeSdkState,
  makeSpotifyAlbum,
  refusal,
  resetSpotify,
  stubLocks,
  stubPlay,
} from '@tests/support/spotify';

const album = makeSpotifyAlbum();
const [one, , three, four] = album.tracks;
const request = (track = one!, position = 0) => ({ album, track, position });

beforeEach(() => {
  installFakeSdk();
  stubLocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  resetSpotify();
});

function setUp() {
  const session = createSignedInSession();
  const adapter = createSpotifyAdapter(session);
  const playback = createAlbumPlayback([adapter]);
  const state = () => playback.state.getState();
  const reaches = (status: string) =>
    vi.waitFor(() => {
      expect(state().status).toBe(status);
    });
  /** The message of the failure. */
  const failure = () =>
    vi.waitFor(() => {
      const { error } = state();
      if (!(error instanceof PlaybackError)) {
        throw new Error('Playback has not failed');
      }
      return error.message;
    });
  return { session, adapter, playback, state, reaches, failure };
}

/** Starts a track and waits until it plays. */
async function playing(trackId = one!.id) {
  const calls = stubPlay();
  const context = setUp();
  context.playback.play(album, trackId);
  await context.reaches('playing');
  return { ...context, calls, player: lastPlayer() };
}

describe('starting', () => {
  it('plays the album from the track and the position', async () => {
    const calls = stubPlay();
    const { adapter } = setUp();
    const { context } = makeContext();

    await adapter.start(request(three, 12.5), context);

    expect(calls).toEqual([
      {
        device: 'device-1',
        token: 'Bearer access-1',
        body: {
          context_uri: 'spotify:album:a',
          offset: { uri: `spotify:track:${three!.id}` },
          position_ms: 12_500,
        },
      },
    ]);
    expect(lastPlayer().options.name).toBe('uyepress');
    const given = vi.fn();
    lastPlayer().options.getOAuthToken(given);
    await vi.waitFor(() => {
      expect(given).toHaveBeenCalledWith('access-1');
    });
  });

  it('keeps one device, and unlocks it in the click', async () => {
    const { playback, reaches, player, calls } = await playing();
    player.activateElement.mockClear();

    playback.skip(album, 1);

    expect(player.activateElement).toHaveBeenCalledOnce();
    await vi.waitFor(() => {
      expect(calls).toHaveLength(2);
    });
    await reaches('playing');
    expect(fakePlayers).toHaveLength(1);
    playback.release();
    expect(player.disconnect).toHaveBeenCalledOnce();
  });

  const missingDevice = () =>
    HttpResponse.json({ error: { status: 404, message: 'Device not found' } }, { status: 404 });

  it('keeps a new device while Spotify learns of it and preserves the track and position', async () => {
    const calls = stubPlay(Array.from({ length: 5 }, () => missingDevice));
    const { adapter } = setUp();
    const { context } = makeContext();

    const starting = adapter.start(request(three, 12.5), context);
    await vi.advanceTimersByTimeAsync(8500);
    await starting;

    expect(calls.map(({ device }) => device)).toEqual(Array(6).fill('device-1'));
    expect(calls.at(-1)?.body).toMatchObject({
      offset: { uri: `spotify:track:${three!.id}` },
      position_ms: 12_500,
    });
    expect(fakePlayers).toHaveLength(1);
  });

  it('drops a reused device immediately and stops after one replacement fails', async () => {
    const { playback, failure, reaches, player } = await playing();
    const calls = stubPlay(Array.from({ length: 7 }, () => missingDevice));
    playback.play(album, three!.id);

    await vi.advanceTimersByTimeAsync(8500);
    await expect(failure()).resolves.toMatch(/could not find this browser/);
    expect(calls.map(({ device }) => device)).toEqual(['device-1', ...Array(6).fill('device-2')]);
    expect(player.disconnect).toHaveBeenCalledOnce();
    expect(fakePlayers[1]?.disconnect).toHaveBeenCalledOnce();

    playback.play(album, three!.id);
    await reaches('playing');
    expect(calls.at(-1)?.device).toBe('device-3');
  });

  it('does not reconnect for a superseded request', async () => {
    const pending = Promise.withResolvers<Response>();
    const calls = stubPlay([() => pending.promise]);
    const { playback, reaches } = setUp();
    playback.play(album, one!.id);
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    playback.play(album, three!.id);
    pending.resolve(missingDevice());
    await reaches('playing');

    expect(calls.map(({ device }) => device)).toEqual(['device-1', 'device-1']);
    expect(fakePlayers).toHaveLength(1);
  });

  it('retries while Spotify does not see the device, and waits as long as it is told', async () => {
    const calls = stubPlay([
      refusal(404, 'NO_ACTIVE_DEVICE'),
      refusal(502),
      refusal(429, undefined, { 'Retry-After': '4' }),
    ]);
    const { playback, reaches } = setUp();
    playback.play(album, one!.id);
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    await vi.advanceTimersByTimeAsync(2000);
    await vi.waitFor(() => {
      expect(calls).toHaveLength(3);
    });
    await vi.advanceTimersByTimeAsync(3000);
    expect(calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1500);

    await reaches('playing');
    expect(calls).toHaveLength(4);
  });

  it('gives up the retries of a superseded start', async () => {
    const calls = stubPlay([refusal(404)]);
    const { playback, reaches, state } = setUp();
    playback.play(album, one!.id);
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    playback.play(album, three!.id);
    await reaches('playing');
    await vi.advanceTimersByTimeAsync(10_000);

    expect(calls.map(({ body }) => body.offset.uri)).toEqual([one!.uri, three!.uri]);
    expect(state().trackId).toBe(three!.id);
  });

  it.each([404, 503])('reports a start that keeps failing with %i', async (status) => {
    stubPlay(Array.from({ length: 6 }, () => refusal(status)));
    const { playback, failure } = setUp();
    playback.play(album, one!.id);
    for (let step = 0; step < 12; step += 1) {
      await vi.advanceTimersByTimeAsync(1000);
    }

    await expect(failure()).resolves.toMatch(new RegExp(String(status)));
  });

  it('does not wait longer than half a minute', async () => {
    const calls = stubPlay([refusal(429, undefined, { 'Retry-After': '60' })]);
    const { playback, failure } = setUp();
    playback.play(album, one!.id);

    await expect(failure()).resolves.toMatch(/429/);
    expect(calls).toHaveLength(1);
  });

  it('is silent after a stop, even when the start lands late', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls = stubPlay([
      async () => {
        await held;
        return new HttpResponse(null, { status: 204 });
      },
    ]);
    const { playback, state } = setUp();
    playback.play(album, one!.id);
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    playback.stop();
    await vi.advanceTimersByTimeAsync(7000);
    release();

    await vi.waitFor(() => {
      expect(lastPlayer().state?.paused).toBe(true);
    });
    expect(state()).toMatchObject({ status: 'stopped', album: null });
  });

  it('starts nothing when it is stopped before the device is ready', async () => {
    class SlowPlayer extends FakeSdkPlayer {
      override connect = vi.fn(() => Promise.resolve(true));
    }
    installFakeSdk(SlowPlayer);
    const calls = stubPlay();
    const { playback } = setUp();
    playback.play(album, one!.id);
    await vi.waitFor(() => {
      expect(fakePlayers).toHaveLength(1);
    });
    playback.stop();
    lastPlayer().emit('ready', { device_id: 'late' });
    await delay(20);

    expect(calls).toEqual([]);
  });

  it('starts where the user sought to meanwhile', async () => {
    const calls = stubPlay();
    const { playback, reaches } = setUp();
    playback.play(album, one!.id);
    playback.seek(album, 30);
    await reaches('playing');

    expect(calls[0]?.body.position_ms).toBe(30_000);
  });

  it('seeks after the start when the request had already left', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls = stubPlay([
      async () => {
        await held;
        return new HttpResponse(null, { status: 204 });
      },
    ]);
    const { playback, reaches } = setUp();
    playback.play(album, one!.id);
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    playback.seek(album, 44);
    release();
    await reaches('playing');

    expect(lastPlayer().seek).toHaveBeenCalledWith(44_000);
  });

  it('turns off shuffle and repeat, which would play another order', async () => {
    const turnedOff: string[] = [];
    server.use(
      http.put('https://api.spotify.com/v1/me/player/:command', ({ request: { url }, params }) => {
        turnedOff.push(`${String(params['command'])}=${new URL(url).searchParams.get('state')!}`);
        if (params['command'] === 'play') {
          lastPlayer().emit(
            'player_state_changed',
            makeSdkState(one!.id, { shuffle: true, repeat_mode: 1 }),
          );
        }
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { playback } = setUp();
    playback.play(album, one!.id);

    await vi.waitFor(() => {
      expect(turnedOff).toEqual(['play=null', 'shuffle=false', 'repeat=off']);
    });
  });

  it('refreshes a rejected token once, then signs out', async () => {
    server.use(
      http.post('https://accounts.spotify.com/api/token', () =>
        HttpResponse.json({ access_token: 'access-2', expires_in: 3600 }),
      ),
    );
    const calls = stubPlay([refusal(401), refusal(401)]);
    const { playback, session } = setUp();
    playback.play(album, one!.id);

    await vi.waitFor(() => {
      expect(session.state.getState()).toMatchObject({
        status: 'signed-out',
        problem: expect.stringMatching(/did not accept/),
      });
    });
    expect(calls.map(({ token }) => token)).toEqual(['Bearer access-1', 'Bearer access-2']);
  });

  it('says so when Spotify accepts the start but plays nothing', async () => {
    server.use(
      http.put(
        'https://api.spotify.com/v1/me/player/play',
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    const { playback, failure, state } = setUp();
    playback.play(album, one!.id);
    await vi.waitFor(() => {
      expect(fakePlayers).toHaveLength(1);
    });
    await vi.advanceTimersByTimeAsync(500);
    lastPlayer().emit('player_state_changed', makeSdkState(one!.id, { paused: true }));
    expect(state().status).toBe('starting');
    await vi.advanceTimersByTimeAsync(11_000);

    await expect(failure()).resolves.toMatch(/did not start/);
  });

  it('needs the URIs of the album and the track', async () => {
    const { adapter } = setUp();

    await expect(
      adapter.start({ ...request(), album: { ...album, uri: null } }, makeContext().context),
    ).rejects.toThrow(PlaybackError);
  });
});

describe('playing', () => {
  it('asks for the position while it plays, and stops asking in a pause', async () => {
    const { player, state, playback, reaches } = await playing();
    player.state = { ...player.state!, position: 7000 };
    await vi.advanceTimersByTimeAsync(1100);
    expect(state().position).toBe(7);

    playback.toggle(album);
    await reaches('paused');
    player.getCurrentState.mockClear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(player.getCurrentState).not.toHaveBeenCalled();

    playback.toggle(album);
    await reaches('playing');
    playback.seek(album, 9);
    expect(player.seek).toHaveBeenCalledWith(9000);
    playback.stop();
    player.getCurrentState.mockClear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(player.getCurrentState).not.toHaveBeenCalled();
  });

  it('follows Spotify to the next track without starting it', async () => {
    const { player, state, calls } = await playing();

    player.emit('player_state_changed', makeSdkState(one!.id, { position: 99_000 }));
    player.emit('player_state_changed', makeSdkState(one!.id, { paused: true }));
    player.emit(
      'player_state_changed',
      makeSdkState(three!.id, {
        paused: true,
        previous_tracks: [{ id: one!.id, uri: one!.uri }],
      }),
    );
    player.emit('player_state_changed', makeSdkState(three!.id, { duration: 102_000 }));

    expect(state()).toMatchObject({ trackId: three!.id, status: 'playing', duration: 102 });
    expect(calls).toHaveLength(1);
  });

  it.each([
    [
      'its original ID',
      { id: 'x', uri: 'spotify:track:x', linked_from: { id: three!.id, uri: null } },
    ],
    [
      'its original URI',
      { id: 'x', uri: 'spotify:track:x', linked_from: { id: null, uri: three!.uri } },
    ],
    ['its URI', { id: null, uri: three!.uri }],
    ['its place in the album', { id: 'x', uri: 'spotify:track:x' }],
  ])('recognizes a track by %s', async (_, current_track) => {
    const { player, state } = await playing();

    player.emit('player_state_changed', makeSdkState('x', { current_track }));
    player.emit('player_state_changed', makeSdkState('x', { current_track, position: 1000 }));

    expect(state()).toMatchObject({ trackId: three!.id, status: 'playing', position: 1 });
  });

  it('stops at the end of the album', async () => {
    const { player, state, calls } = await playing(four!.id);
    player.emit('player_state_changed', makeSdkState(four!.id, { position: 98_000 }));
    await vi.advanceTimersByTimeAsync(100);

    // Spotify rewinds the album to its first track.
    player.emit('player_state_changed', makeSdkState(one!.id, { paused: true }));
    player.emit('player_state_changed', makeSdkState(one!.id, { paused: true }));

    expect(state()).toMatchObject({ status: 'stopped', trackId: four!.id, error: null });
    expect(calls).toHaveLength(1);
  });

  it('stops at the end when the last track is among the previous ones', async () => {
    const { player, state } = await playing(four!.id);

    player.emit(
      'player_state_changed',
      makeSdkState(four!.id, {
        paused: true,
        previous_tracks: [{ id: four!.id, uri: four!.uri }],
      }),
    );

    expect(state().status).toBe('stopped');
  });

  it('silences the recommendations that follow the album', async () => {
    const { player, state } = await playing(four!.id);

    player.emit('player_state_changed', makeSdkState('other', { context: { uri: null } }));
    expect(state()).toMatchObject({ status: 'stopped', error: null });
    expect(player.state?.paused).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    player.emit('player_state_changed', makeSdkState('other', { context: { uri: null } }));

    expect(player.state?.paused).toBe(true);
    expect(player.state?.track_window.current_track?.id).toBe('other');
  });

  it('leaves alone what the user starts on the device later', async () => {
    const { player, playback } = await playing();
    playback.stop();
    await vi.advanceTimersByTimeAsync(6000);

    player.emit('player_state_changed', makeSdkState('other', { context: { uri: null } }));

    expect(player.state?.paused).toBe(false);
  });

  it('does not take a pause at the start for the end', async () => {
    const { player, state, playback, reaches } = await playing(four!.id);
    player.emit('player_state_changed', makeSdkState(four!.id, { position: 99_000 }));
    playback.toggle(album);
    await reaches('paused');
    playback.seek(album, 0);
    player.emit('player_state_changed', makeSdkState(four!.id, { paused: true }));
    expect(state()).toMatchObject({ status: 'paused', position: 0 });

    playback.toggle(album);
    await reaches('playing');
    player.emit('player_state_changed', makeSdkState(four!.id, { paused: true }));
    expect(state().status).toBe('paused');
  });
});

describe('failures', () => {
  it.each([
    ['PREMIUM_REQUIRED', refusal(403, 'PREMIUM_REQUIRED'), /Premium/],
    ['another refusal', refusal(403, 'UNKNOWN'), /refused playback/],
    ['insufficient scope', refusal(403, 'INSUFFICIENT_SCOPE'), /playback permission/],
    [
      'an account outside the app',
      () => new HttpResponse('User not registered in the Developer Dashboard', { status: 403 }),
      /dashboard/,
    ],
    ['no connection', () => HttpResponse.error(), /Could not reach/],
  ])('explains %s of the Web API', async (_, answer, message) => {
    stubPlay([answer]);
    const { playback, failure } = setUp();
    playback.play(album, one!.id);

    await expect(failure()).resolves.toMatch(message);
  });

  it.each([
    ['account_error', /Premium/],
    ['initialization_error', /browser cannot/],
    ['not_ready', /lost its connection/],
    ['autoplay_failed', /blocked/],
    ['playback_error', /could not play/],
  ] as const)('explains %s', async (event, message) => {
    const { player, failure, playback, reaches } = await playing();
    player.emit(event, { message: 'x', device_id: 'device-1' });
    await expect(failure()).resolves.toMatch(message);

    // A lost device is replaced; a failed track keeps it.
    playback.toggle(album);
    await reaches('playing');
    expect(fakePlayers).toHaveLength(/autoplay|playback/.test(event) ? 1 : 2);
  });

  it('ignores the report that a pause found nothing to pause', async () => {
    const { player, state } = await playing();
    player.emit('playback_error', {
      message: 'Cannot perform operation; no list was loaded.',
    });

    expect(state().status).toBe('playing');
  });

  it('fails while it connects', async () => {
    class RefusedPlayer extends FakeSdkPlayer {
      override connect = vi.fn(() => Promise.resolve(false));
    }
    installFakeSdk(RefusedPlayer);
    const { playback, failure } = setUp();
    playback.play(album, one!.id);

    await expect(failure()).resolves.toMatch(/did not start/);
  });

  it('gives up on a device that never becomes ready', async () => {
    class SilentPlayer extends FakeSdkPlayer {
      override connect = vi.fn(() => Promise.resolve(true));
    }
    installFakeSdk(SilentPlayer);
    const { playback, failure } = setUp();
    playback.play(album, one!.id);
    await vi.waitFor(() => {
      expect(fakePlayers).toHaveLength(1);
    });
    await vi.advanceTimersByTimeAsync(16_000);

    await expect(failure()).resolves.toMatch(/did not start/);
  });

  it('signs out when Spotify rejects the token', async () => {
    const { player, session, failure } = await playing();
    player.emit('authentication_error', { message: 'x' });

    expect(session.state.getState()).toMatchObject({ status: 'signed-out' });
    await expect(failure()).resolves.toMatch(/did not accept/);
  });

  it('stops when the session ends', async () => {
    const { session, failure, player } = await playing();
    session.end('Ended elsewhere');

    await expect(failure()).resolves.toMatch(/Ended elsewhere/);
    expect(player.disconnect).toHaveBeenCalled();
  });

  it('keeps the user signed in when the token cannot be refreshed now', async () => {
    const { player, session, failure } = await playing();
    vi.spyOn(session, 'accessToken').mockRejectedValue(new PlaybackError('Offline'));
    player.options.getOAuthToken((token) => {
      expect(token).toBe('');
      player.emit('authentication_error', { message: 'x' });
    });

    await expect(failure()).resolves.toMatch(/Offline/);
    expect(session.state.getState().status).toBe('signed-in');
  });

  it('explains that another device or another album took over', async () => {
    const { player, failure, playback, reaches } = await playing();
    player.emit('player_state_changed', null);
    await expect(failure()).resolves.toMatch(/another device/);

    playback.toggle(album);
    await reaches('playing');
    player.emit('player_state_changed', makeSdkState('other', { context: { uri: 'x' } }));
    await expect(failure()).resolves.toMatch(/outside this album/);
  });
});

describePlaybackAdapterContract('createSpotifyAdapter', () => {
  vi.useRealTimers();
  let refused = false;
  stubPlay([
    () => {
      const status = refused ? 403 : 204;
      return new HttpResponse(refused ? '{}' : null, { status });
    },
  ]);
  return {
    adapter: createSpotifyAdapter(createSignedInSession()),
    album,
    isPlaying: () => lastPlayerState() === 'playing',
    refuse: () => {
      refused = true;
    },
  };
});

function lastPlayerState(): string {
  return fakePlayers.at(-1)?.state?.paused === false ? 'playing' : 'silent';
}
