import type { Page } from '@playwright/test';

/** Sends the sign-in form back at once with `outcome` added to the state; records the visits. */
export async function stubSignInForm(
  page: Page,
  outcome: Readonly<Record<string, string>>,
): Promise<URL[]> {
  const visits: URL[] = [];
  await page.route('https://accounts.spotify.com/authorize*', async (route) => {
    const url = new URL(route.request().url());
    visits.push(url);
    const query = new URLSearchParams({
      ...outcome,
      state: url.searchParams.get('state') ?? '',
    });
    await route.fulfill({
      status: 302,
      headers: {
        location: `${url.searchParams.get('redirect_uri') ?? ''}?${query.toString()}`,
      },
    });
  });
  return visits;
}

/** Replaces the Spotify services inside the page; a start answers with `playStatus`. */
export async function installFakeSpotify(page: Page, playStatus = 204): Promise<void> {
  await page.addInitScript((status) => {
    type State = Record<string, unknown> & { paused: boolean; position: number };
    let state: State | null = null;
    let since = 0;
    const listeners = new Map<string, (value: unknown) => void>();
    const change = (changes: Partial<State>): Promise<void> => {
      if (state !== null) {
        state = { ...state, ...now(), ...changes };
        since = Date.now();
        listeners.get('player_state_changed')?.(state);
      }
      return Promise.resolve();
    };
    const now = (): State | null =>
      state === null || state.paused
        ? state
        : { ...state, position: state.position + Date.now() - since };
    Object.assign(window, {
      Spotify: {
        Player: class {
          addListener(event: string, listener: (value: unknown) => void): void {
            listeners.set(event, listener);
          }
          connect(): Promise<boolean> {
            setTimeout(() => listeners.get('ready')?.({ device_id: 'fake' }));
            return Promise.resolve(true);
          }
          disconnect(): void {
            listeners.clear();
          }
          getCurrentState = () => Promise.resolve(now());
          activateElement = () => Promise.resolve();
          pause = () => change({ paused: true });
          resume = () => change({ paused: false });
          seek = (position: number) => change({ position });
        },
      },
    });
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === 'https://accounts.spotify.com/api/token') {
        return Promise.resolve(
          Response.json({ access_token: 'a', refresh_token: 'r', expires_in: 3600 }),
        );
      }
      if (!url.startsWith('https://api.spotify.com/')) {
        return original(input, init);
      }
      if (status === 204) {
        const { context_uri, offset } = JSON.parse(init?.body as string) as {
          context_uri: string;
          offset: { uri: string };
        };
        state = {
          context: { uri: context_uri },
          paused: false,
          position: 0,
          duration: 200_000,
          repeat_mode: 0,
          shuffle: false,
          track_window: {
            current_track: { id: offset.uri.replace('spotify:track:', ''), uri: offset.uri },
            previous_tracks: [],
          },
        };
        since = Date.now();
        void change({});
        return Promise.resolve(new Response(null, { status }));
      }
      return Promise.resolve(
        Response.json({ error: { status, reason: 'PREMIUM_REQUIRED' } }, { status }),
      );
    };
  }, playStatus);
}

/** Gives the mock reviews the same IDs after every load, as a server would. */
export async function keepReviewIds(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let count = 0;
    crypto.randomUUID = () => {
      count += 1;
      return `00000000-0000-4000-8000-${String(count).padStart(12, '0')}`;
    };
  });
}
