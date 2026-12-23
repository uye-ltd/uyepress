import { QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { cacheReview, reviewKeys, reviewQueries } from '@/entities/review';
import type { Review, ReviewListFilter, ReviewSummary } from '@/entities/review';
import { createTestQueryClient } from '@tests/support';
import { createFakeReviewRepository, makeReview, makeTech } from '@tests/support/review';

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

const older = makeReview({ id: 'r1', updated_at: '2026-01-01T00:00:00Z' });
const newer = makeReview({ id: 'r2', updated_at: '2026-01-01T12:00:00Z' });
const written = makeReview({ id: 'r1', updated_at: '2026-01-02T00:00:00Z' });

async function setupList(filter: ReviewListFilter = {}) {
  const repository = createFakeReviewRepository([newer, older]);
  const list = vi.spyOn(repository, 'list');
  const queryClient = createTestQueryClient();
  const options = reviewQueries.list(repository, filter);
  const observer = new QueryObserver(queryClient, options);
  const unsubscribe = observer.subscribe(() => undefined);
  await vi.waitFor(() => {
    expect(queryClient.getQueryData(options.queryKey)).toBeDefined();
  });
  list.mockClear();
  const rows = (): readonly ReviewSummary[] | undefined =>
    queryClient.getQueryData(options.queryKey);
  return { list, repository, queryClient, options, observer, rows, unsubscribe };
}

describe('cacheReview and the lists', () => {
  it('updates the row and its place without reading the list', async () => {
    const { list, queryClient, rows, unsubscribe } = await setupList();

    await cacheReview(queryClient, {
      ...written,
      artist_query: 'Queried artist',
      tech: makeTech({ artist: '', title: 'Renamed', year: 1990, label: 'Soleilmoon' }),
    });

    expect(rows()?.map(({ id }) => id)).toEqual(['r1', 'r2']);
    expect(rows()?.[0]).toMatchObject({
      artist: 'Queried artist',
      album: 'Renamed',
      year: 1990,
      label: 'Soleilmoon',
    });
    expect(list).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('breaks a tie of update times by ID', async () => {
    const { queryClient, rows, unsubscribe } = await setupList();

    await cacheReview(queryClient, { ...older, updated_at: newer.updated_at });

    expect(rows()?.map(({ id }) => id)).toEqual(['r1', 'r2']);
    unsubscribe();
  });

  it('reads the lists for a review none of them holds', async () => {
    const { list, queryClient, unsubscribe } = await setupList();

    await cacheReview(queryClient, makeReview({ id: 'r3' }));

    expect(list).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('reads a filtered list again only when a matched field changes', async () => {
    const { list, queryClient, unsubscribe } = await setupList({ q: 'animo' });

    await cacheReview(queryClient, written);
    expect(list).not.toHaveBeenCalled();

    await cacheReview(queryClient, { ...written, tech: makeTech({ title: 'Heresy' }) });
    expect(list).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('keeps an outdated list outdated when it stores a row', async () => {
    const { queryClient, options, unsubscribe } = await setupList();
    unsubscribe();
    await queryClient.invalidateQueries({ queryKey: options.queryKey });

    await cacheReview(queryClient, written);

    expect(queryClient.getQueryState(options.queryKey)?.isInvalidated).toBe(true);
  });

  it('repeats a list read that started before the write', async () => {
    const { list, repository, queryClient, observer, rows, unsubscribe } = await setupList();
    const stale = await repository.list();
    await repository.update('r1', { tech: makeTech({ title: 'Fresh' }) });
    const fresh = await repository.get('r1');
    const read = Promise.withResolvers<ReviewSummary[]>();
    list.mockClear().mockReturnValueOnce(read.promise);
    void observer.refetch();

    await cacheReview(queryClient, fresh);
    read.resolve([...stale]);

    await vi.waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    expect(list).toHaveBeenCalledTimes(2);
    expect(rows()?.find(({ id }) => id === 'r1')?.album).toBe('Fresh');
    unsubscribe();
  });

  it('restarts a first list read, which has no rows to update', async () => {
    const repository = createFakeReviewRepository([older]);
    const list = vi.spyOn(repository, 'list').mockReturnValueOnce(new Promise(() => undefined));
    const queryClient = createTestQueryClient();
    const options = reviewQueries.list(repository);
    const unsubscribe = new QueryObserver(queryClient, options).subscribe(() => undefined);

    await cacheReview(queryClient, written);

    await vi.waitFor(() => {
      expect(queryClient.getQueryData(options.queryKey)).toHaveLength(1);
    });
    expect(list).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
