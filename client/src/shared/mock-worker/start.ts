import { setupWorker } from 'msw/browser';

import {
  createAuthDb,
  createHandlers,
  createPublishingDb,
  createReviewsDb,
  SAMPLE_REVIEWS,
} from '@/shared/mocks';

/**
 * Starts the mock service worker with sample reviews; requests without a handler go to the
 * network. The admin session lasts for the tab, like the cookie until it expires.
 */
export async function startMockWorker(baseUrl: string): Promise<void> {
  const db = createReviewsDb({ lookupDelayMs: 2000, seed: SAMPLE_REVIEWS });
  const auth = createAuthDb({ storage: sessionStorage });
  const worker = setupWorker(...createHandlers(db, baseUrl, createPublishingDb(db), auth));
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true });
}
