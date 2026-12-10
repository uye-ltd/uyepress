import '@testing-library/jest-dom/vitest';

import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';

import { resetDraftStore } from '@/features/autosave-review/model/draft-store';
import { resetAutoLookupStore } from '@/features/refresh-lookup/model/auto-lookup-store';

import { server } from './msw';

// Script tests run in Node, without a DOM.
if ('Selection' in globalThis) {
  // happy-dom has no layout and no Selection.modify. ProseMirror calls it when a single click moves
  // the cursor, then checks the result and sets the selection itself if nothing moved.
  Selection.prototype.modify = () => undefined;
}

beforeAll(() => {
  // Any request without a handler fails the test; tests never reach the network.
  server.listen({ onUnhandledFrame: 'error' });
});

beforeEach(() => {
  // Unexpected warnings and errors fail the test, like `filterwarnings = error` in pytest.
  for (const method of ['warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      throw new Error(`Unexpected console.${method}: ${args.map(String).join(' ')}`);
    });
  }
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  // Drafts outlive components by design; each test starts without any.
  resetDraftStore();
  resetAutoLookupStore();
});

afterAll(() => {
  server.close();
});
