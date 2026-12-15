import * as z from 'zod';

import { PlaybackError } from '../model/playback-error';
import type { SpotifySession } from '../model/spotify-session';

import { PREMIUM_REQUIRED, SIGN_IN_REJECTED } from './spotify-device';

const PLAYER_URL = 'https://api.spotify.com/v1/me/player';
const TIMEOUT_MS = 10_000;
/** Spotify learns of a new device within a few seconds and answers 404 until then. */
const RETRY_DELAYS_MS = [500, 1000, 1500, 2000, 3000];
const DEVICE_RETRY_DELAYS_MS = [500, 1000];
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

/** Spotify no longer recognizes the SDK device targeted by a command. */
export class SpotifyDeviceNotFoundError extends PlaybackError {
  constructor() {
    super('Spotify could not find this browser’s player. Press Play to reconnect.');
  }
}

async function readFailure(response: Response) {
  const text = await response.text().catch(() => '');
  try {
    return errorSchema.safeParse(JSON.parse(text)).data?.error ?? { message: text };
  } catch {
    return { message: text };
  }
}

function forbiddenReason(reason: string | undefined, message: string): string {
  if (reason === 'PREMIUM_REQUIRED') return 'premium_required';
  if (/not (be )?registered|allowlist/i.test(message)) return 'account_not_allowed';
  if (reason === 'INSUFFICIENT_SCOPE' || /insufficient.*scope/i.test(message)) {
    return 'insufficient_scope';
  }
  if (reason === 'NOT_PLAYABLE' || reason === 'TRACK_NOT_PLAYABLE' || reason === 'UNAVAILABLE') {
    return 'track_unavailable';
  }
  return 'forbidden';
}

const forbiddenMessages: Readonly<Record<string, string>> = {
  premium_required: PREMIUM_REQUIRED,
  account_not_allowed: NOT_LISTED,
  insufficient_scope: 'Spotify did not grant playback permission. Connect again.',
  track_unavailable: UNAVAILABLE,
};

async function failureOf(response: Response) {
  const { message = '', reason } = await readFailure(response);
  if (response.status === 403) {
    const code = forbiddenReason(reason, message);
    return {
      code,
      error: new PlaybackError(forbiddenMessages[code] ?? 'Spotify refused playback (403).'),
    };
  }
  if (
    response.status === 404 &&
    (reason === 'DEVICE_NOT_FOUND' || /^device not found[.!]?$/i.test(message.trim()))
  ) {
    return { code: 'device_not_found', error: new SpotifyDeviceNotFoundError() };
  }
  return {
    code: undefined,
    error: new PlaybackError(
      `Spotify could not start playback (${String(response.status)}). Try again.`,
    ),
  };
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
  freshDevice: boolean,
  logFailure: (fields: Readonly<Record<string, unknown>>) => void,
): Promise<void> {
  const missingDeviceDelays = freshDevice ? DEVICE_RETRY_DELAYS_MS : [];
  for (let attempt = 0; !isDone(); attempt += 1) {
    const response = await send();
    if (response.ok || isDone()) {
      return;
    }
    const failure = await failureOf(response);
    if (isDone()) return;
    const delay =
      failure.code === 'device_not_found'
        ? missingDeviceDelays[attempt]
        : retryDelay(response, RETRY_DELAYS_MS[attempt]);
    logFailure({
      phase: 'play',
      status: response.status,
      reason: failure.code,
      attempt: attempt + 1,
    });
    if (delay === undefined) throw failure.error;
    await new Promise((resolve) => {
      setTimeout(resolve, delay);
    });
  }
}
