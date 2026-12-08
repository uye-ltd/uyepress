import { setupWorker } from 'msw/browser';

import { createHandlers, createReviewsDb } from '@/shared/mocks';

/** Starts the mock service worker with sample reviews; requests without a handler go to the network. */
export async function startMockWorker(baseUrl: string): Promise<void> {
  const db = createReviewsDb({
    lookupDelayMs: 2000,
    seed: [
      { artist: 'Daniel Crommie', album: 'Animosity', done: true },
      { artist: 'Lustmord', album: 'Dark Matter', done: true },
    ],
  });
  const worker = setupWorker(...createHandlers(db, baseUrl));
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true });
}
