import { createStore } from 'zustand';

import { challengeOf, randomText } from '../lib/pkce';
import { rememberSignIn } from '../lib/spotify-redirect';
import type { SpotifyRedirect } from '../lib/spotify-redirect';
import {
  GrantRejectedError,
  readToken,
  requestToken,
  SCOPES,
  TOKEN_KEY,
  writeToken,
} from '../lib/spotify-token';

import { getPlaybackErrorMessage, PlaybackError } from './playback-error';
import type { AlbumRepository } from './repository';
import type { PlaybackSignIn, SignInState } from './sign-in';

const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const EXPIRED = 'The Spotify session has ended. Connect again.';
const NOT_CONFIGURED = 'Spotify is not configured on the server.';
/** A token this close to its expiry is replaced first. */
const MARGIN_MS = 60_000;

const PROBLEMS: Readonly<Record<Exclude<SpotifyRedirect['kind'], 'code'>, string>> = {
  denied: 'You did not allow access to Spotify.',
  refused: 'Spotify could not sign you in. Try again.',
  mismatch: 'This sign-in was not started here. Connect again.',
};

/** Signed-in user of Spotify in this browser. */
export interface SpotifySession extends PlaybackSignIn {
  /** Finishes a sign-in that returned to the page; failures become the `problem`. */
  readonly complete: (redirect: SpotifyRedirect) => Promise<void>;
  /** Returns a valid token, and never the `rejected` one; refreshes it once for all callers. */
  readonly accessToken: (rejected?: string) => Promise<string>;
  /** Signs out. */
  readonly end: (problem: string) => void;
}

/** Runs `task` in one tab at a time: a refresh spends the refresh token of every tab. */
async function exclusively<T>(task: () => Promise<T>): Promise<T> {
  return await navigator.locks.request(TOKEN_KEY, task);
}

/** Creates the Spotify session kept in this browser. */
export function createSpotifySession(
  albums: Pick<AlbumRepository, 'spotifyClientId'>,
  page: Pick<Location, 'origin' | 'hostname' | 'assign'> = window.location,
): SpotifySession {
  const redirectUri = `${page.origin}/`;
  const stored = (problem: string | null = null): SignInState => ({
    status: readToken() === null ? 'signed-out' : 'signed-in',
    problem,
  });
  const store = createStore<SignInState>()(() => stored());
  let refreshing: Promise<string> | null = null;

  window.addEventListener('storage', ({ key }) => {
    if (key === TOKEN_KEY || key === null) {
      store.setState(stored());
    }
  });

  const end = (problem: string): void => {
    writeToken(null);
    store.setState(stored(problem));
  };
  const requireClientId = async (): Promise<string> => {
    const id = await albums.spotifyClientId();
    if (id === null) {
      throw new PlaybackError(NOT_CONFIGURED);
    }
    return id;
  };

  const refresh = async (rejected: string | undefined): Promise<string> => {
    // Another tab may have refreshed the token while this one waited.
    const token = readToken();
    if (token === null) {
      throw new PlaybackError(EXPIRED);
    }
    if (isUsable(token, rejected)) {
      return token.access;
    }
    const isCurrent = () => {
      const current = readToken();
      return current?.access === token.access && current.refresh === token.refresh;
    };
    try {
      const next = await requestToken(
        {
          grant_type: 'refresh_token',
          refresh_token: token.refresh,
          client_id: await requireClientId(),
        },
        token.refresh,
      );
      // A sign-out or another sign-in during the request wins.
      if (!isCurrent()) {
        throw new PlaybackError(EXPIRED);
      }
      writeToken(next);
      return next.access;
    } catch (error) {
      if (!(error instanceof GrantRejectedError)) {
        throw error;
      }
      if (isCurrent()) end(EXPIRED);
      throw new PlaybackError(EXPIRED, { cause: error });
    }
  };

  return {
    state: store,
    obstacle: async () => {
      if (page.hostname === 'localhost') {
        const address = page.origin.replace('localhost', '127.0.0.1');
        return `Spotify does not accept localhost. Open ${address} to connect.`;
      }
      return (await albums.spotifyClientId()) === null ? NOT_CONFIGURED : null;
    },
    start: async () => {
      const clientId = await requireClientId();
      const verifier = randomText();
      const state = randomText();
      const url = new URL(AUTHORIZE_URL);
      url.search = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: SCOPES.join(' '),
        code_challenge_method: 'S256',
        code_challenge: await challengeOf(verifier),
        state,
      }).toString();
      const { pathname, search, hash } = location;
      rememberSignIn({ state, verifier, returnTo: pathname + search + hash });
      page.assign(url.href);
    },
    complete: async (redirect) => {
      if (redirect.kind !== 'code') {
        store.setState(stored(PROBLEMS[redirect.kind]));
        return;
      }
      store.setState({ status: 'signing-in', problem: null });
      try {
        const token = await requestToken({
          grant_type: 'authorization_code',
          code: redirect.code,
          redirect_uri: redirectUri,
          client_id: await requireClientId(),
          code_verifier: redirect.verifier,
        });
        writeToken(token);
        store.setState(stored());
      } catch (error) {
        store.setState(
          stored(
            error instanceof GrantRejectedError
              ? 'The Spotify sign-in has expired. Connect again.'
              : getPlaybackErrorMessage(error),
          ),
        );
      }
    },
    accessToken: async (rejected) => {
      const token = readToken();
      if (token !== null && isUsable(token, rejected)) {
        return token.access;
      }
      refreshing ??= exclusively(() => refresh(rejected)).finally(() => {
        refreshing = null;
      });
      return refreshing;
    },
    end,
  };
}

function isUsable(
  token: { readonly access: string; readonly expiresAt: number },
  rejected: string | undefined,
): boolean {
  return token.access !== rejected && token.expiresAt > Date.now() + MARGIN_MS;
}
