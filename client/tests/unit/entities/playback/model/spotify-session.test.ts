import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSpotifySession, takeSpotifyRedirect } from '@/entities/playback';
import { readToken, SCOPES, TOKEN_KEY, writeToken } from '@/entities/playback/lib/spotify-token';
import { server } from '@tests/support';
import { createSignedInSession, resetSpotify, stubLocks } from '@tests/support/spotify';

const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const ORIGIN = 'http://127.0.0.1:8011';

let locks: ReturnType<typeof stubLocks>;

beforeEach(() => {
  locks = stubLocks();
  resetSpotify();
  history.replaceState(null, '', '/reviews/r1?x=1');
});

afterEach(() => {
  resetSpotify();
  history.replaceState(null, '', '/');
});

const tokens = (overrides: object = {}) => ({
  access_token: 'access-2',
  refresh_token: 'refresh-2',
  expires_in: 3600,
  scope: SCOPES.join(' '),
  ...overrides,
});

/** Answers token requests and records their forms. */
function stubTokens(
  answer: () => Response | Promise<Response> = () => HttpResponse.json(tokens()),
) {
  const forms: Record<string, string>[] = [];
  server.use(
    http.post(TOKEN_URL, async ({ request }) => {
      forms.push(Object.fromEntries(new URLSearchParams(await request.text())));
      return answer();
    }),
  );
  return forms;
}

function createSession(clientId: string | null = 'client', origin = ORIGIN) {
  const assign = vi.fn<(url: string | URL) => void>();
  const session = createSpotifySession(
    { spotifyClientId: () => Promise.resolve(clientId) },
    { origin, hostname: new URL(origin).hostname, assign },
  );
  return { session, assign, state: () => session.state.getState() };
}

/** Leaves for Spotify, and returns with `query` and the state of that sign-in. */
async function returnWith(query: Record<string, string>) {
  const left = createSession();
  await left.session.start();
  const address = new URL(String(left.assign.mock.calls[0]?.[0]));
  history.replaceState(
    null,
    '',
    `/?${new URLSearchParams({ state: address.searchParams.get('state')!, ...query }).toString()}`,
  );
  return { ...createSession(), address, redirect: takeSpotifyRedirect() };
}

const path = () => location.pathname + location.search;

describe('signing in', () => {
  it('goes to Spotify and comes back signed in, at the page the user left', async () => {
    const forms = stubTokens();
    const { session, state, address, redirect } = await returnWith({ code: 'secret-code' });

    expect(path()).toBe('/reviews/r1?x=1');
    expect(takeSpotifyRedirect()).toBeNull();
    const done = session.complete(redirect!);
    expect(state().status).toBe('signing-in');
    await done;

    expect(state()).toEqual({ status: 'signed-in', problem: null });
    expect(address.origin + address.pathname).toBe('https://accounts.spotify.com/authorize');
    expect(Object.fromEntries(address.searchParams)).toMatchObject({
      response_type: 'code',
      client_id: 'client',
      redirect_uri: `${ORIGIN}/`,
      scope: 'streaming user-read-email user-read-private user-modify-playback-state',
      code_challenge_method: 'S256',
    });
    expect(forms).toEqual([
      {
        grant_type: 'authorization_code',
        code: 'secret-code',
        redirect_uri: `${ORIGIN}/`,
        client_id: 'client',
        code_verifier: expect.stringMatching(/^[\w-]{43,128}$/),
      },
    ]);
    const hash = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(forms[0]?.['code_verifier']),
    );
    expect(address.searchParams.get('code_challenge')).toBe(
      btoa(String.fromCharCode(...new Uint8Array(hash)))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', ''),
    );
    await expect(session.accessToken()).resolves.toBe('access-2');
  });

  it.each([
    ['access_denied', /did not allow/],
    ['server_error', /could not sign you in/],
  ])('explains %s', async (error, message) => {
    const { session, state, redirect } = await returnWith({ error });
    await session.complete(redirect!);

    expect(path()).toBe('/reviews/r1?x=1');
    expect(state()).toMatchObject({
      status: 'signed-out',
      problem: expect.stringMatching(message),
    });
  });

  it('refuses a sign-in with another state, and never sends its code', async () => {
    const forms = stubTokens();
    const { session, state, redirect } = await returnWith({ code: 'c', state: 'forged' });
    await session.complete(redirect!);

    expect(state().problem).toMatch(/not started here/);
    expect(forms).toEqual([]);
  });

  it('refuses a sign-in that this tab did not start', () => {
    history.replaceState(null, '', '/?code=c&state=s');

    expect(takeSpotifyRedirect()).toEqual({ kind: 'mismatch' });
    expect(path()).toBe('/');
  });

  it.each(['https://evil.example/x', '//evil.example/x', String.raw`/\evil.example`, 'x'])(
    'does not return to %s',
    (returnTo) => {
      sessionStorage.setItem(
        'uyepress-spotify-sign-in',
        JSON.stringify({ state: 's', verifier: 'v', returnTo }),
      );
      history.replaceState(null, '', '/?code=c&state=s');

      expect(takeSpotifyRedirect()).toMatchObject({ kind: 'code' });
      expect(path()).toBe('/');
    },
  );

  it.each(['/', '/?state=s', '/reviews/r1?code=c&state=s'])('leaves %s alone', (address) => {
    history.replaceState(null, '', address);

    expect(takeSpotifyRedirect()).toBeNull();
    expect(path()).toBe(address);
  });

  it.each([
    [
      'an expired code',
      () => HttpResponse.json({ error: 'invalid_grant' }, { status: 400 }),
      /expired/,
    ],
    [
      'a wrong client',
      () => HttpResponse.json({ error: 'invalid_client' }, { status: 400 }),
      /client ID/,
    ],
    ['an outage', () => new HttpResponse('x', { status: 500 }), /500/],
    ['no connection', () => HttpResponse.error(), /Could not reach/],
    ['an odd answer', () => HttpResponse.json({}), /unexpectedly/],
    ['missing scopes', () => HttpResponse.json(tokens({ scope: 'streaming' })), /permissions/],
  ])('explains %s', async (_, answer, message) => {
    stubTokens(answer);
    const { session, state, redirect } = await returnWith({ code: 'c' });
    await session.complete(redirect!);

    expect(state()).toMatchObject({
      status: 'signed-out',
      problem: expect.stringMatching(message),
    });
  });

  it('says why signing in is not possible', async () => {
    await expect(createSession().session.obstacle()).resolves.toBeNull();
    await expect(
      createSession('client', 'http://localhost:8011').session.obstacle(),
    ).resolves.toContain('http://127.0.0.1:8011');
    const { session, assign } = createSession(null);
    await expect(session.obstacle()).resolves.toMatch(/not configured/);
    await expect(session.start()).rejects.toThrow(/not configured/);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('the token', () => {
  it('is refreshed once for every caller, and the new refresh token is kept', async () => {
    const forms = stubTokens();
    const session = createSignedInSession({ expiresAt: Date.now() + 1000 });

    await expect(
      Promise.all([session.accessToken(), session.accessToken(), session.accessToken()]),
    ).resolves.toEqual(['access-2', 'access-2', 'access-2']);
    expect(forms).toEqual([
      { grant_type: 'refresh_token', refresh_token: 'refresh-1', client_id: 'client' },
    ]);
    expect(readToken()).toMatchObject({ access: 'access-2', refresh: 'refresh-2' });
  });

  it('keeps the refresh token that Spotify does not replace', async () => {
    stubTokens(() => HttpResponse.json(tokens({ refresh_token: undefined, scope: undefined })));
    const session = createSignedInSession();

    await expect(session.accessToken('access-1')).resolves.toBe('access-2');
    expect(readToken()?.refresh).toBe('refresh-1');
  });

  it('is refreshed by one tab at a time', async () => {
    const forms = stubTokens();
    const first = createSignedInSession({ expiresAt: 0 });
    const second = createSpotifySession({ spotifyClientId: () => Promise.resolve('client') });

    await Promise.all([first.accessToken(), second.accessToken()]);

    expect(locks).toHaveBeenCalledTimes(2);
    expect(forms).toHaveLength(1);
  });

  it('ends the session when Spotify rejects the grant, without leaving the page', async () => {
    stubTokens(() => HttpResponse.json({ error: 'invalid_grant' }, { status: 400 }));
    writeToken({ access: 'a', refresh: 'r', expiresAt: 0 });
    const { session, assign, state } = createSession();

    await expect(session.accessToken()).rejects.toThrow(/has ended/);

    expect(state()).toEqual({
      status: 'signed-out',
      problem: 'The Spotify session has ended. Connect again.',
    });
    expect(readToken()).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    await expect(session.accessToken()).rejects.toThrow(/has ended/);
  });

  it('keeps a new sign-in when an older refresh is rejected', async () => {
    const started = Promise.withResolvers<undefined>();
    const finish = Promise.withResolvers<undefined>();
    stubTokens(async () => {
      started.resolve(undefined);
      await finish.promise;
      return HttpResponse.json({ error: 'invalid_grant' }, { status: 400 });
    });
    const session = createSignedInSession({ expiresAt: 0 });
    const rejected = session.accessToken().catch((error: unknown) => error);
    await started.promise;
    const next = { access: 'new-access', refresh: 'new-refresh', expiresAt: Date.now() + 3600000 };
    writeToken(next);
    finish.resolve(undefined);

    await expect(rejected).resolves.toMatchObject({ message: expect.stringMatching(/has ended/) });
    expect(readToken()).toEqual(next);
    expect(session.state.getState().status).toBe('signed-in');
  });

  it('is kept when the refresh fails for another reason', async () => {
    stubTokens(() => new HttpResponse(null, { status: 503 }));
    const session = createSignedInSession({ expiresAt: 0 });

    await expect(session.accessToken()).rejects.toThrow(/503/);
    expect(session.state.getState().status).toBe('signed-in');
  });

  it('does not come back after a sign-out during the refresh', async () => {
    stubTokens(async () => {
      await delay(20);
      return HttpResponse.json(tokens());
    });
    const session = createSignedInSession({ expiresAt: 0 });
    const token = session.accessToken();
    session.end('x');

    await expect(token).rejects.toThrow();
    expect(readToken()).toBeNull();
  });

  it('follows a sign-in of another tab, and ignores damaged storage', () => {
    const { session } = createSession();
    const announce = (value: string): void => {
      localStorage.setItem(TOKEN_KEY, value);
      window.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY }));
    };

    announce(JSON.stringify({ access: 'a', refresh: 'r', expiresAt: 1 }));
    expect(session.state.getState().status).toBe('signed-in');
    announce('{');
    expect(session.state.getState().status).toBe('signed-out');
  });
});
