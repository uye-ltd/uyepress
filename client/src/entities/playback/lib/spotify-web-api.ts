import * as z from 'zod';

import { PlaybackError } from '../model/playback-error';
import type { SpotifySession } from '../model/spotify-session';

import { PREMIUM_REQUIRED, SIGN_IN_REJECTED } from './spotify-device';

const PLAYER_URL = 'https://api.spotify.com/v1/me/player';
const TIMEOUT_MS = 10_000;
/** Spotify learns of a new device within a few seconds and answers 404 until then. */
const RETRY_DELAYS_MS = [500, 1000, 1500, 2000, 3000];
const LONGEST_WAIT_SECONDS = 30;

const UNREACHABLE = 'Could not reach Spotify. Check your connection and try again.';
const UNAVAILABLE = 'This track is not available on Spotify for your account.';
const NOT_LISTED = 'Add this Spotify account to the users of the app in the Spotify dashboard.';

/** Sends a command to the player of the user, with a new token if the first one is rejected. */
export async function sendCommand(
  session: Pick<SpotifySession, 'accessToken' | 'end'>,
  path: string,
  query: Readonly<Record<string, string>>,
  body?: object,
): Promise<Response> {
  const url = `${PLAYER_URL}${path}?${new URLSearchParams(query).toString()}`;
  const send = (token: string): Promise<Response> =>
    fetch(url, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch((error: unknown) => {
      throw new PlaybackError(UNREACHABLE, { cause: error });
    });
  const token = await session.accessToken();
  const response = await send(token);
  if (response.status !== 401) {
    return response;
  }
  const second = await send(await session.accessToken(token));
  if (second.status === 401) {
    session.end(SIGN_IN_REJECTED);
    throw new PlaybackError(SIGN_IN_REJECTED);
  }
  return second;
}

const errorSchema = z.object({
  error: z.object({ message: z.string().optional(), reason: z.string().optional() }),
});

async function toPlaybackError(response: Response): Promise<PlaybackError> {
  const text = await response.text().catch(() => '');
  if (response.status !== 403) {
    return new PlaybackError(
      `Spotify could not start playback (${String(response.status)}). Try again.`,
    );
  }
  let reason: string | undefined;
  try {
    reason = errorSchema.safeParse(JSON.parse(text)).data?.error.reason;
  } catch {
    // Spotify explains some refusals in plain text.
  }
  if (reason === 'PREMIUM_REQUIRED') {
    return new PlaybackError(PREMIUM_REQUIRED);
  }
  return new PlaybackError(/not (be )?registered/i.test(text) ? NOT_LISTED : UNAVAILABLE);
}

/** Milliseconds to wait before another attempt, or undefined when it would not help. */
function retryDelay(response: Response, fallback: number | undefined): number | undefined {
  if (response.status === 429) {
    const seconds = Number(response.headers.get('Retry-After') ?? Number.NaN);
    if (seconds > LONGEST_WAIT_SECONDS) {
      return undefined;
    }
    return fallback === undefined ? undefined : seconds > 0 ? seconds * 1000 : fallback;
  }
  return response.status === 404 || response.status >= 500 ? fallback : undefined;
}

/** Repeats `send` until Spotify accepts it, or `isDone` says that it no longer matters. */
export async function sendWithRetries(
  send: () => Promise<Response>,
  isDone: () => boolean,
): Promise<void> {
  for (let attempt = 0; !isDone(); attempt += 1) {
    const response = await send();
    if (response.ok || isDone()) {
      return;
    }
    const delay = retryDelay(response, RETRY_DELAYS_MS[attempt]);
    if (delay === undefined) {
      throw await toPlaybackError(response);
    }
    await new Promise((resolve) => {
      setTimeout(resolve, delay);
    });
  }
}
