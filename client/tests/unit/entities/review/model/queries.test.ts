import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  LOOKUP_POLL_MS,
  reviewKeys,
  reviewQueries,
  SCHEDULE_POLL_MS,
  SCHEDULE_POLL_WINDOW_MS,
} from '@/entities/review/model/queries';
import { isLookupActive } from '@/entities/review/model/review';
import { createTestQueryClient } from '@tests/support';
import { createFakeReviewRepository, makePublication, makeReview } from '@tests/support/review';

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

  describe('polling a scheduled review', () => {
    const now = new Date('2030-01-01T12:00:00Z');
    const detail = reviewQueries.detail(createFakeReviewRepository(), 'r1')
      .refetchInterval as Interval;
    const scheduled = (offsetMs: number) =>
      makeReview({
        status: 'scheduled',
        publication: makePublication({
          scheduled_at: new Date(now.getTime() + offsetMs).toISOString(),
        }),
      });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('waits until the scheduled time, then polls for a bounded period', () => {
      vi.useFakeTimers();
      vi.setSystemTime(now);
      expect(detail({ state: { data: scheduled(60_000) } })).toBe(60_000);
      expect(detail({ state: { data: scheduled(-1000) } })).toBe(SCHEDULE_POLL_MS);
      expect(detail({ state: { data: scheduled(-SCHEDULE_POLL_WINDOW_MS - 1) } })).toBe(false);
    });

    it('stays under the largest timer delay and ignores other statuses', () => {
      vi.useFakeTimers();
      vi.setSystemTime(now);
      const far = detail({ state: { data: scheduled(90 * 24 * 3600_000) } });
      expect(far).toBeGreaterThan(0);
      expect(far).toBeLessThan(2 ** 31);
      const draft = makeReview({ status: 'draft' });
      expect(detail({ state: { data: draft } })).toBe(false);
      expect(
        detail({ state: { data: makeReview({ status: 'scheduled', publication: null }) } }),
      ).toBe(false);
    });
  });
});
