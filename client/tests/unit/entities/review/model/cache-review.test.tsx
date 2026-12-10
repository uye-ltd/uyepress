import { QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { cacheReview, reviewKeys, reviewQueries } from '@/entities/review';
import type { Review } from '@/entities/review';
import { createTestQueryClient } from '@tests/support';
import { createFakeReviewRepository, makeReview } from '@tests/support/review';

function setup(initial: Review) {
  const repository = createFakeReviewRepository([initial]);
  const get = vi.spyOn(repository, 'get');
  const queryClient = createTestQueryClient();
  const observer = new QueryObserver(queryClient, reviewQueries.detail(repository, initial.id));
  const unsubscribe = observer.subscribe(() => undefined);
  return { get, repository, queryClient, unsubscribe };
}

describe('cacheReview', () => {
  it('keeps a write over a read that started before it and resolves later', async () => {
    const stale = makeReview({ id: 'r1', updated_at: '2026-01-01T00:00:00Z' });
    const fresh = makeReview({ id: 'r1', updated_at: '2026-01-02T00:00:00Z' });
    const { repository, queryClient, unsubscribe } = setup(stale);
    const read = Promise.withResolvers<Review>();
    vi.spyOn(repository, 'get').mockReturnValueOnce(read.promise);

    await vi.waitFor(() => {
      expect(queryClient.isFetching({ queryKey: reviewKeys.detail('r1') })).toBe(1);
    });
    const written = cacheReview(queryClient, fresh);
    read.resolve(stale);
    await written;
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(queryClient.getQueryData(reviewKeys.detail('r1'))).toEqual(fresh);
    unsubscribe();
  });

  it('fills a query that has no data yet and refreshes the lists', async () => {
    const review = makeReview({ id: 'r1' });
    const { repository, queryClient, unsubscribe } = setup(review);
    vi.spyOn(repository, 'get').mockReturnValue(new Promise(() => undefined));
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await vi.waitFor(() => {
      expect(queryClient.isFetching()).toBe(1);
    });

    await cacheReview(queryClient, review);

    expect(queryClient.getQueryData(reviewKeys.detail('r1'))).toEqual(review);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: reviewKeys.lists() });
    unsubscribe();
  });

  it('keeps polling a running lookup afterwards', async () => {
    const running = makeReview({ id: 'r1', lookup_status: 'running' });
    const { get, queryClient, unsubscribe } = setup(running);
    await vi.waitFor(() => {
      expect(get).toHaveBeenCalledTimes(1);
    });

    await cacheReview(queryClient, running);

    await vi.waitFor(
      () => {
        expect(get.mock.calls.length).toBeGreaterThan(1);
      },
      { timeout: 4000 },
    );
    unsubscribe();
  });
});
