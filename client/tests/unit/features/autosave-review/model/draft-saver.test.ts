import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewNotFoundError, reviewQueries } from '@/entities/review';
import type { Review, ReviewPatch } from '@/entities/review';
import { createDraftSaver } from '@/features/autosave-review/model/draft-saver';
import {
  hasUnsavedDrafts,
  resetDraftStore,
  useDraftStore,
} from '@/features/autosave-review/model/draft-store';
import { ApiError, NetworkError } from '@/shared/api';
import { createFakeReviewRepository, makeReview, makeTech } from '@tests/support/review';

const review = makeReview({ id: 'r1' });
const offline = new NetworkError(new TypeError('Failed to fetch'));
const draft = () => useDraftStore.getState().drafts['r1'];

function setup() {
  const repository = createFakeReviewRepository([review]);
  const update = vi.spyOn(repository, 'update');
  // The cache sets no timers of its own.
  const queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const saver = createDraftSaver({ repository, queryClient, delayMs: 100 });
  const stop = saver.start();
  return { repository, queryClient, update, saver, stop };
}

/** Makes the next update wait for `succeed` or `fail`. */
function holdUpdate(update: ReturnType<typeof setup>['update']) {
  const { promise, resolve, reject } = Promise.withResolvers<Review>();
  let sent: ReviewPatch = {};
  update.mockImplementationOnce((_id, patch) => {
    sent = patch;
    return promise;
  });
  return {
    succeed: (second: number) => {
      resolve({
        ...review,
        ...(sent.tech === undefined ? {} : { tech: sent.tech }),
        ...(sent.post_mode === undefined ? {} : { post_mode: sent.post_mode }),
        updated_at: `2026-01-01T00:00:0${String(second)}.000Z`,
      });
    },
    fail: reject,
  };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const artist = (name: string) => ({ tech: makeTech({ artist: name }) });

beforeEach(() => {
  vi.useFakeTimers();
  resetDraftStore();
  useDraftStore.getState().hydrate(review);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('saving and the review list', () => {
  it('updates the row without requesting the list', async () => {
    const { repository, queryClient, saver } = setup();
    const list = vi.spyOn(repository, 'list');
    const options = reviewQueries.list(repository);
    const unsubscribe = new QueryObserver(queryClient, options).subscribe(() => undefined);
    await settle();
    list.mockClear();

    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(100);

    expect(queryClient.getQueryData(options.queryKey)).toMatchObject([{ artist: 'Edited' }]);
    expect(list).not.toHaveBeenCalled();
    unsubscribe();
  });
});

describe('retrying a failed save', () => {
  it('repeats a transient failure with a growing delay until it succeeds', async () => {
    const { update, saver } = setup();
    update.mockRejectedValueOnce(offline).mockRejectedValueOnce(new ApiError(503, undefined, ''));
    saver.change('r1', artist('Edited'));

    await vi.advanceTimersByTimeAsync(100);
    expect(update).toHaveBeenCalledTimes(1);
    expect(draft()?.status).toBe('error');
    await vi.advanceTimersByTimeAsync(2000);
    expect(update).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3999);
    expect(update).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(update).toHaveBeenCalledTimes(3);
    expect(draft()?.status).toBe('saved');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never waits longer than a minute', async () => {
    const { update, saver } = setup();
    update.mockRejectedValue(offline);
    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(600_000);
    update.mockClear();

    await vi.advanceTimersByTimeAsync(60_000);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('leaves a rejected edit for the author', async () => {
    const { update, saver } = setup();
    update.mockRejectedValueOnce(new ApiError(422, undefined, ''));
    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(600_000);
    saver.retryFailed();
    await settle();

    expect(update).toHaveBeenCalledTimes(1);
    expect(draft()).toMatchObject({ status: 'error', dirty: ['tech'] });
  });

  it('retries transient failures at once when asked', async () => {
    const { update, saver } = setup();
    update.mockRejectedValueOnce(offline);
    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(100);

    saver.retryFailed();
    await settle();
    expect(update).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives way to a new edit', async () => {
    const { update, saver } = setup();
    update.mockRejectedValueOnce(offline);
    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(100);
    saver.change('r1', artist('Edited again'));
    await vi.advanceTimersByTimeAsync(600_000);

    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenLastCalledWith('r1', artist('Edited again'), { keepalive: false });
  });

  it('keeps the debounce of an edit made while the failing request was in flight', async () => {
    const { update, saver } = setup();
    const held = holdUpdate(update);
    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(100);
    saver.change('r1', artist('Edited again'));
    held.fail(offline);
    await vi.advanceTimersByTimeAsync(100);

    expect(update).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no timer after the saver stops', async () => {
    const { update, saver, stop } = setup();
    const held = holdUpdate(update);
    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(100);
    stop();
    held.fail(offline);
    await settle();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('saving when the page may close', () => {
  it('sends pending edits together with those in flight, without waiting', async () => {
    const { update, saver } = setup();
    const older = holdUpdate(update);
    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(100);
    saver.change('r1', { post_mode: 'text' });
    const newer = holdUpdate(update);
    void saver.flushAll({ keepalive: true });

    expect(update).toHaveBeenLastCalledWith(
      'r1',
      { ...artist('Edited'), post_mode: 'text' },
      { keepalive: true },
    );
    older.succeed(1);
    await settle();
    expect(draft()?.saving).toBe(true);
    newer.succeed(2);
    await settle();
    expect(draft()).toMatchObject({ saving: false, dirty: [], status: 'saved' });
    expect(hasUnsavedDrafts()).toBe(false);
  });

  it('does not repeat a request that already outlives the page', async () => {
    const { update, saver } = setup();
    const held = holdUpdate(update);
    saver.change('r1', artist('Edited'));
    void saver.flushAll({ keepalive: true });
    void saver.flushAll({ keepalive: true });
    expect(update).toHaveBeenCalledTimes(1);

    held.succeed(1);
    await settle();
    expect(draft()?.status).toBe('saved');
  });

  it('is not disturbed when the older request fails', async () => {
    const { update, saver } = setup();
    const older = holdUpdate(update);
    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(100);
    const newer = holdUpdate(update);
    void saver.flushAll({ keepalive: true });
    newer.succeed(1);
    older.fail(offline);
    await settle();

    expect(draft()).toMatchObject({ status: 'saved', dirty: [] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps every edit for a retry when the newer request fails', async () => {
    const { update, saver } = setup();
    const older = holdUpdate(update);
    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(100);
    saver.change('r1', { post_mode: 'text' });
    const newer = holdUpdate(update);
    void saver.flushAll({ keepalive: true });
    older.succeed(1);
    newer.fail(offline);
    await settle();
    expect(draft()?.status).toBe('error');

    await vi.advanceTimersByTimeAsync(2000);
    expect(update).toHaveBeenLastCalledWith(
      'r1',
      { ...artist('Edited'), post_mode: 'text' },
      { keepalive: false },
    );
  });

  it('saves again when the server handled the older request last', async () => {
    const { update, saver } = setup();
    const older = holdUpdate(update);
    saver.change('r1', artist('Old'));
    await vi.advanceTimersByTimeAsync(100);
    saver.change('r1', artist('New'));
    const newer = holdUpdate(update);
    void saver.flushAll({ keepalive: true });
    newer.succeed(1);
    older.succeed(2);
    await settle();

    expect(update).toHaveBeenCalledTimes(3);
    expect(update).toHaveBeenLastCalledWith('r1', artist('New'), { keepalive: false });
    expect(draft()).toMatchObject({ status: 'saved', dirty: [] });
  });
});

describe('a review that no longer exists', () => {
  it('discards the draft, its timer, and a request that finishes later', async () => {
    const { update, saver } = setup();
    const held = holdUpdate(update);
    saver.change('r1', artist('One'));
    await vi.advanceTimersByTimeAsync(100);
    saver.change('r1', artist('Two'));

    saver.discard('r1');
    expect(draft()).toBeUndefined();
    held.succeed(5);
    await vi.advanceTimersByTimeAsync(1000);

    expect(draft()).toBeUndefined();
    expect(update).toHaveBeenCalledTimes(1);
    expect(hasUnsavedDrafts()).toBe(false);
  });

  it('treats a not-found save as nothing to save', async () => {
    const { update, saver } = setup();
    update.mockRejectedValueOnce(new ReviewNotFoundError('r1'));
    saver.change('r1', artist('Edited'));
    await vi.advanceTimersByTimeAsync(100);

    expect(hasUnsavedDrafts()).toBe(false);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
