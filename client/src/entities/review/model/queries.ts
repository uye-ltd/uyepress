import { keepPreviousData, queryOptions } from '@tanstack/react-query';

import type { PostDraft } from './publication';
import type { ReviewRepository } from './repository';
import { isLookupActive } from './review';
import type { ReviewListFilter } from './review';

/** How often reviews with a queued or running lookup are polled. */
export const LOOKUP_POLL_MS = 1500;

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
        isLookupActive(query.state.data?.lookup_status) ? LOOKUP_POLL_MS : false,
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
