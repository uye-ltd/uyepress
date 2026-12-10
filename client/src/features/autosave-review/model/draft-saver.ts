import type { QueryClient } from '@tanstack/react-query';

import { reviewKeys } from '@/entities/review';
import type { ReviewPatch, ReviewRepository } from '@/entities/review';

import { useDraftStore } from './draft-store';
import type { DraftField, ReviewDraft } from './draft-store';

/** Default wait after the last keystroke before a draft is saved. */
const AUTOSAVE_DELAY_MS = 800;

/** Saves review drafts in the background: debounced, one request per review at a time. */
export interface DraftSaver {
  /** Records local changes and saves them after the debounce delay. */
  change: (id: string, changes: Partial<Pick<ReviewDraft, DraftField>>) => void;
  /** Saves a review's pending changes now; resolves when nothing is left to save. */
  flush: (id: string, options?: { keepalive?: boolean }) => Promise<void>;
  /** Saves every review's pending changes now. */
  flushAll: (options?: { keepalive?: boolean }) => Promise<void>;
}

function toPatch(draft: ReviewDraft, fields: readonly DraftField[]): ReviewPatch {
  return {
    ...(fields.includes('body') ? { body: draft.body } : {}),
    ...(fields.includes('tech') ? { tech: draft.tech } : {}),
    ...(fields.includes('post_mode') ? { post_mode: draft.post_mode } : {}),
  };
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
  const inflight = new Map<string, Promise<void>>();
  const store = useDraftStore;

  const cancelTimer = (id: string): void => {
    clearTimeout(timers.get(id));
    timers.delete(id);
  };

  const send = async (id: string, keepalive: boolean): Promise<void> => {
    const draft = store.getState().drafts[id];
    if (draft === undefined) {
      return;
    }
    const fields = store.getState().startSave(id);
    try {
      const review = await repository.update(id, toPatch(draft, fields), { keepalive });
      store.getState().finishSave(id, fields, review);
      // Later local edits stay in the draft; the cache holds what the server has.
      queryClient.setQueryData(reviewKeys.detail(id), review);
      void queryClient.invalidateQueries({ queryKey: reviewKeys.lists() });
    } catch (error) {
      store.getState().failSave(id, fields, error);
    }
  };

  const flush = async (id: string, { keepalive = false } = {}): Promise<void> => {
    cancelTimer(id);
    // Requests for one review run in order, so an older body never overwrites a newer one.
    for (let running = inflight.get(id); running !== undefined; running = inflight.get(id)) {
      await running;
    }
    if ((store.getState().drafts[id]?.dirty.length ?? 0) === 0) {
      return;
    }
    const request = send(id, keepalive).finally(() => {
      inflight.delete(id);
    });
    inflight.set(id, request);
    await request;
  };

  return {
    change: (id, changes) => {
      store.getState().edit(id, changes);
      cancelTimer(id);
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          void flush(id);
        }, delayMs),
      );
    },
    flush,
    flushAll: async (options) => {
      const ids = Object.entries(store.getState().drafts)
        .filter(([id, draft]) => draft.dirty.length > 0 || draft.saving || timers.has(id))
        .map(([id]) => id);
      await Promise.all(ids.map((id) => flush(id, options)));
    },
  };
}
