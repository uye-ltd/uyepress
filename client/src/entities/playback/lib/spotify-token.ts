import * as z from 'zod';

import { PlaybackError } from '../model/playback-error';

import { parseStored } from './spotify-redirect';

const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const TIMEOUT_MS = 15_000;

/** Where the tokens are kept; shared by the tabs of this origin. */
export const TOKEN_KEY = 'uyepress-spotify-token';

/** What the Web Playback SDK needs, and control of playback. */
export const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-modify-playback-state',
];

const storedSchema = z.object({
  access: z.string(),
  refresh: z.string(),
  /** Milliseconds since the epoch. */
  expiresAt: z.number(),
});

/** Tokens of a signed-in user. */
export type SpotifyToken = z.infer<typeof storedSchema>;

const responseSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  expires_in: z.number(),
  scope: z.string().optional(),
});

/** The grant is spent or revoked: only a new sign-in helps. */
export class GrantRejectedError extends Error {
  override readonly name = 'GrantRejectedError';
}

export function readToken(): SpotifyToken | null {
  return parseStored(storedSchema, localStorage.getItem(TOKEN_KEY));
}

export function writeToken(token: SpotifyToken | null): void {
  if (token === null) {
    localStorage.removeItem(TOKEN_KEY);
  } else {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
  }
}

async function post(fields: Record<string, string>): Promise<Response> {
  try {
    return await fetch(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new PlaybackError('Could not reach Spotify. Check your connection and try again.', {
      cause: error,
    });
  }
}

function toError(status: number, body: unknown): Error {
  const { error } = z.object({ error: z.string() }).safeParse(body).data ?? {};
  if (error === 'invalid_grant') {
    return new GrantRejectedError();
  }
  return new PlaybackError(
    error === 'invalid_client'
      ? 'Spotify does not know the client ID of this app.'
      : `Spotify could not sign you in (${String(status)}). Try again.`,
  );
}

/** Whether Spotify gave every permission; a response without a list gave what was asked. */
function hasScopes(granted: string | undefined): boolean {
  const scopes = granted?.split(' ');
  return scopes === undefined || SCOPES.every((scope) => scopes.includes(scope));
}

/** Requests tokens; `refresh` is kept when Spotify does not replace it. */
export async function requestToken(
  fields: Record<string, string>,
  refresh = '',
): Promise<SpotifyToken> {
  const response = await post(fields);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw toError(response.status, body);
  }
  const token = responseSchema.safeParse(body).data;
  if (token === undefined) {
    throw new PlaybackError('Spotify answered unexpectedly. Try again.');
  }
  if (!hasScopes(token.scope)) {
    throw new PlaybackError('Spotify did not give the permissions playback needs.');
  }
  return {
    access: token.access_token,
    refresh: token.refresh_token ?? refresh,
    expiresAt: Date.now() + token.expires_in * 1000,
  };
}
