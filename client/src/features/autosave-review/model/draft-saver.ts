import type { QueryClient } from '@tanstack/react-query';

import { cacheReview, ReviewNotFoundError } from '@/entities/review';
import type { Review, ReviewPatch, ReviewRepository } from '@/entities/review';
import { isTransientError } from '@/shared/api';

import { useDraftStore } from './draft-store';
import type { DraftField, ReviewDraft } from './draft-store';

/** Default wait after the last keystroke before a draft is saved. */
const AUTOSAVE_DELAY_MS = 800;

/** Wait before the first automatic retry of a failed save; doubles with each failure. */
const RETRY_DELAY_MS = 2000;
const MAX_RETRY_DELAY_MS = 60_000;

/** Saves review drafts in the background: debounced, one request per review at a time. */
export interface DraftSaver {
  /** Records local changes and saves them after the debounce delay. */
  change: (id: string, changes: Partial<Pick<ReviewDraft, DraftField>>) => void;
  /**
   * Saves a review's pending changes now; resolves when nothing is left to save. With
   * `keepalive` it does not wait for a request in flight, because the page may be closing.
   */
  flush: (id: string, options?: { keepalive?: boolean }) => Promise<void>;
  /** Saves every review's pending changes now. */
  flushAll: (options?: { keepalive?: boolean }) => Promise<void>;
  /**
   * Forgets a review's draft, timers, and retries, for a review that was deleted. A request
   * still in flight no longer changes anything when it finishes.
   */
  discard: (id: string) => void;
  /** Repeats the saves that failed for a transient reason now. */
  retryFailed: () => void;
  /** Allows automatic retries until the returned function is called. */
  start: () => () => void;
}

interface SaveRequest {
  readonly fields: readonly DraftField[];
  readonly keepalive: boolean;
  readonly response: Promise<Review>;
  /** Resolves once the result is in the draft store. */
  readonly done: Promise<void>;
}

function toPatch(draft: ReviewDraft, fields: readonly DraftField[]): ReviewPatch {
  return {
    ...(fields.includes('body') ? { body: draft.body } : {}),
    ...(fields.includes('tech') ? { tech: draft.tech } : {}),
    ...(fields.includes('post_mode') ? { post_mode: draft.post_mode } : {}),
  };
}

/** Whether the server handled a replaced request after the one that returned `review`. */
function wasHandledAfter(
  replaced: PromiseSettledResult<Review | undefined>,
  review: Review,
): boolean {
  return (
    replaced.status === 'fulfilled' &&
    replaced.value !== undefined &&
    Date.parse(replaced.value.updated_at) >= Date.parse(review.updated_at)
  );
}

/** Creates a saver that writes drafts from the draft store through `repository`. */
export function createDraftSaver({
  repository,
  queryClient,
  delayMs = AUTOSAVE_DELAY_MS,
}: {
  repository: ReviewRepository;
  queryClient: QueryClient;
  delayMs?: number;
}): DraftSaver {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** The newest request of each review; only its result counts. */
  const inflight = new Map<string, SaveRequest>();
  /** Transient failures in a row of the reviews that wait for a retry. */
  const failures = new Map<string, number>();
  let retrying = false;
  const store = useDraftStore;

  const cancelTimer = (id: string): void => {
    clearTimeout(timers.get(id));
    timers.delete(id);
  };

  const schedule = (id: string, delay: number): void => {
    cancelTimer(id);
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void flush(id);
      }, delay),
    );
  };

  const discard = (id: string): void => {
    cancelTimer(id);
    failures.delete(id);
    inflight.delete(id);
    store.getState().discard(id);
  };

  const onFailure = (id: string, fields: readonly DraftField[], error: unknown): void => {
    store.getState().failSave(id, fields, error);
    if (!isTransientError(error)) {
      failures.delete(id);
      return;
    }
    const count = failures.get(id) ?? 0;
    failures.set(id, count + 1);
    // A timer that is already set belongs to a newer edit.
    if (retrying && !timers.has(id)) {
      schedule(id, Math.min(RETRY_DELAY_MS * 2 ** count, MAX_RETRY_DELAY_MS));
    }
  };

  const finish = async (
    id: string,
    { fields, response }: Pick<SaveRequest, 'fields' | 'response'>,
    replaced: SaveRequest | undefined,
  ): Promise<void> => {
    const [result, older] = await Promise.allSettled([response, replaced?.response]);
    if (inflight.get(id)?.response !== response) {
      return;
    }
    inflight.delete(id);
    if (result.status === 'rejected') {
      if (result.reason instanceof ReviewNotFoundError) {
        // The review is gone, so there is nothing to save.
        discard(id);
        return;
      }
      onFailure(id, fields, result.reason);
      return;
    }
    const review = result.value;
    const draft = store.getState().drafts[id];
    if (draft !== undefined && wasHandledAfter(older, review)) {
      // The server now holds older values.
      store.getState().edit(id, toPatch(draft, fields));
      await send(id, false);
      return;
    }
    failures.delete(id);
    store.getState().finishSave(id, fields, review);
    // Later local edits stay in the draft; the cache holds what the server has.
    await cacheReview(queryClient, review);
  };

  /** Sends the pending changes, replacing the request in flight, if any. */
  const send = (id: string, keepalive: boolean): Promise<void> => {
    const replaced = inflight.get(id);
    const draft = store.getState().drafts[id];
    if (draft === undefined) {
      return Promise.resolve();
    }
    const fields = store.getState().startSave(id, replaced?.fields);
    const response = repository.update(id, toPatch(draft, fields), { keepalive });
    const done = finish(id, { fields, response }, replaced);
    inflight.set(id, { fields, keepalive, response, done });
    return done;
  };

  // A closing page cancels an ordinary request, so its fields are sent again.
  const mustSend = (id: string, keepalive: boolean): boolean =>
    (store.getState().drafts[id]?.dirty.length ?? 0) > 0 ||
    (keepalive && inflight.get(id)?.keepalive === false);

  // Requests for one review run in order, so an older body never overwrites a newer one.
  const waitForRequests = async (id: string): Promise<void> => {
    for (let running = inflight.get(id); running !== undefined; running = inflight.get(id)) {
      await running.done;
    }
  };

  const flush = async (id: string, { keepalive = false } = {}): Promise<void> => {
    cancelTimer(id);
    if (!keepalive) {
      await waitForRequests(id);
      cancelTimer(id);
    }
    await (mustSend(id, keepalive) ? send(id, keepalive) : inflight.get(id)?.done);
  };

  return {
    change: (id, changes) => {
      store.getState().edit(id, changes);
      schedule(id, delayMs);
    },
    flush,
    discard,
    flushAll: async (options) => {
      const ids = Object.entries(store.getState().drafts)
        .filter(([id, draft]) => draft.dirty.length > 0 || draft.saving || timers.has(id))
        .map(([id]) => id);
      await Promise.all(ids.map((id) => flush(id, options)));
    },
    retryFailed: () => {
      for (const id of failures.keys()) {
        void flush(id);
      }
    },
    start: () => {
      retrying = true;
      return () => {
        retrying = false;
      };
    },
  };
}
