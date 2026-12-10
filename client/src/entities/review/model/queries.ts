import { keepPreviousData, queryOptions } from '@tanstack/react-query';

import type { PostDraft } from './publication';
import type { ReviewRepository } from './repository';
import { isLookupActive } from './review';
import type { Review, ReviewListFilter } from './review';

/** How often reviews with a queued or running lookup are polled. */
export const LOOKUP_POLL_MS = 1500;

/** How often a scheduled review is polled once its time has come, until the scheduler acts. */
export const SCHEDULE_POLL_MS = 5000;

/** How long after its time a scheduled review is polled before the page gives up. */
export const SCHEDULE_POLL_WINDOW_MS = 10 * 60_000;

/** The longest delay `setTimeout` accepts; a far-off schedule is rechecked at this interval. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Delay before a scheduled review should be read again: until its time, then every few seconds
 * for a bounded period while the scheduler publishes it. `false` when nothing is expected.
 */
function scheduledPollDelay(review: Review | undefined): number | false {
  if (review?.status !== 'scheduled') {
    return false;
  }
  const at = Date.parse(review.publication?.scheduled_at ?? '');
  if (Number.isNaN(at)) {
    return false;
  }
  const left = at - Date.now();
  if (left > 0) {
    return Math.min(left, MAX_TIMER_MS);
  }
  return -left <= SCHEDULE_POLL_WINDOW_MS ? SCHEDULE_POLL_MS : false;
}

/** Query keys for review data; invalidate `reviewKeys.all` after any change. */
export const reviewKeys = {
  all: ['reviews'] as const,
  lists: () => [...reviewKeys.all, 'list'] as const,
  list: (filter: ReviewListFilter = {}) =>
    [...reviewKeys.lists(), { status: filter.status ?? null, q: filter.q ?? '' }] as const,
  detail: (id: string) => [...reviewKeys.all, 'detail', id] as const,
  tagSuggestions: (id: string) => [...reviewKeys.all, 'tag-suggestions', id] as const,
  render: (draft: PostDraft) => [...reviewKeys.all, 'render', draft] as const,
};

/** Query options for review data read through `repository`. */
export const reviewQueries = {
  list: (repository: ReviewRepository, filter: ReviewListFilter = {}) =>
    queryOptions({
      queryKey: reviewKeys.list(filter),
      queryFn: () => repository.list(filter),
      // Keeps lookup spinners in the list current.
      refetchInterval: (query) =>
        query.state.data?.some((review) => isLookupActive(review.lookup_status)) === true
          ? LOOKUP_POLL_MS
          : false,
    }),
  detail: (repository: ReviewRepository, id: string) =>
    queryOptions({
      queryKey: reviewKeys.detail(id),
      queryFn: () => repository.get(id),
      refetchInterval: (query) =>
        isLookupActive(query.state.data?.lookup_status)
          ? LOOKUP_POLL_MS
          : scheduledPollDelay(query.state.data),
    }),
  tagSuggestions: (repository: ReviewRepository, id: string) =>
    queryOptions({
      queryKey: reviewKeys.tagSuggestions(id),
      queryFn: () => repository.tagSuggestions(id),
    }),
  render: (repository: ReviewRepository, draft: PostDraft) =>
    queryOptions({
      queryKey: reviewKeys.render(draft),
      queryFn: () => repository.render(draft),
      // The previous post stays on screen while the next one renders.
      placeholderData: keepPreviousData,
      staleTime: Infinity,
    }),
};
