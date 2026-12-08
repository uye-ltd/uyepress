import { describe, expect, it } from 'vitest';

import { LOOKUP_POLL_MS, reviewKeys, reviewQueries } from '@/entities/review/model/queries';
import { isLookupActive } from '@/entities/review/model/review';
import { createTestQueryClient } from '@tests/support';
import { createFakeReviewRepository, makeReview } from '@tests/support/review';

type Interval = (query: { state: { data: unknown } }) => number | false;

describe('reviewQueries', () => {
  it('reads reviews under reviewKeys.all', async () => {
    const review = makeReview();
    const repository = createFakeReviewRepository([review]);
    const queryClient = createTestQueryClient();

    await expect(queryClient.query(reviewQueries.detail(repository, review.id))).resolves.toEqual(
      review,
    );
    await expect(queryClient.query(reviewQueries.list(repository))).resolves.toHaveLength(1);
    await expect(
      queryClient.query(reviewQueries.tagSuggestions(repository, review.id)),
    ).resolves.toEqual([]);
    expect(reviewKeys.list({ q: 'x' })).toEqual(['reviews', 'list', { status: null, q: 'x' }]);
  });

  it('polls while a lookup is queued or running', () => {
    const repository = createFakeReviewRepository();
    const detail = reviewQueries.detail(repository, 'r1').refetchInterval as Interval;
    const list = reviewQueries.list(repository).refetchInterval as Interval;

    expect(detail({ state: { data: makeReview({ lookup_status: 'running' }) } })).toBe(
      LOOKUP_POLL_MS,
    );
    expect(detail({ state: { data: makeReview({ lookup_status: 'done' }) } })).toBe(false);
    expect(list({ state: { data: [{ lookup_status: 'pending' }] } })).toBe(LOOKUP_POLL_MS);
    expect(list({ state: { data: undefined } })).toBe(false);
  });

  it('tells active lookups apart', () => {
    expect(isLookupActive('pending')).toBe(true);
    expect(isLookupActive('failed')).toBe(false);
    expect(isLookupActive(undefined)).toBe(false);
  });
});
