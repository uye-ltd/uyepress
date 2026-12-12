import type { Page } from '@playwright/test';

declare global {
  interface Window {
    serverDown?: boolean;
  }
}

/** Stops and starts the server, as the page sees it. */
export interface FakeServer {
  /** Fails every API request the way an unreachable server does, until `start`. */
  stop: () => Promise<void>;
  start: () => Promise<void>;
}

/**
 * Makes the API reachable only while the fake server runs and the browser is online; call it before
 * the first navigation. The mock service worker answers requests itself, out of reach of
 * `page.route()` and even offline, so requests fail before they reach it.
 */
export async function fakeServer(page: Page): Promise<FakeServer> {
  await page.addInitScript(() => {
    const send = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const unreachable = window.serverDown === true || !navigator.onLine;
      return unreachable && url.pathname.startsWith('/api/')
        ? Promise.reject(new TypeError('Failed to fetch'))
        : send(input, init);
    };
  });
  const setDown = (down: boolean): Promise<void> =>
    page.evaluate((value) => {
      window.serverDown = value;
    }, down);
  return { stop: () => setDown(true), start: () => setDown(false) };
}
