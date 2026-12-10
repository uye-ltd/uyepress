import * as z from 'zod';

const PENDING_KEY = 'uyepress-spotify-sign-in';

const pendingSchema = z.object({ state: z.string(), verifier: z.string(), returnTo: z.string() });

/** A sign-in that left the page, kept in the tab until Spotify returns. */
export type PendingSignIn = z.infer<typeof pendingSchema>;

/** Outcome of a sign-in form. */
export type SpotifyRedirect =
  | { readonly kind: 'code'; readonly code: string; readonly verifier: string }
  | { readonly kind: 'denied' | 'refused' | 'mismatch' };

/** Remembers a sign-in before the page leaves for Spotify. */
export function rememberSignIn(pending: PendingSignIn): void {
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
}

/** Parses JSON that may be missing or damaged. */
export function parseStored<T>(schema: z.ZodType<T>, text: string | null): T | null {
  try {
    return schema.safeParse(JSON.parse(text ?? 'null')).data ?? null;
  } catch {
    return null;
  }
}

/** Returns a path on this origin, or the start page. */
function safePath(path: string): string {
  const url = URL.parse(path, location.origin);
  return path.startsWith('/') && url?.origin === location.origin
    ? url.pathname + url.search + url.hash
    : '/';
}

function readOutcome(params: URLSearchParams, pending: PendingSignIn | null): SpotifyRedirect {
  const matches = pending?.state === params.get('state');
  if (pending === null || !matches) {
    return { kind: 'mismatch' };
  }
  const code = params.get('code');
  if (code !== null) {
    return { kind: 'code', code, verifier: pending.verifier };
  }
  return { kind: params.get('error') === 'access_denied' ? 'denied' : 'refused' };
}

/**
 * Takes the outcome of a sign-in out of the address and goes back to the page the user left.
 * Call it once, before the router reads the address. Returns null on any other page.
 */
export function takeSpotifyRedirect(): SpotifyRedirect | null {
  const params = new URLSearchParams(location.search);
  if (
    location.pathname !== '/' ||
    !params.has('state') ||
    !(params.has('code') || params.has('error'))
  ) {
    return null;
  }
  const pending = parseStored(pendingSchema, sessionStorage.getItem(PENDING_KEY));
  sessionStorage.removeItem(PENDING_KEY);
  history.replaceState(null, '', safePath(pending?.returnTo ?? '/'));
  return readOutcome(params, pending);
}
