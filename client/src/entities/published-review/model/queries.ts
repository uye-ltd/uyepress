import { infiniteQueryOptions, keepPreviousData, queryOptions } from '@tanstack/react-query';

import { normalizeFilter } from './filter';
import type { ReviewFilter } from './published-review';
import type { PublishedReviewRepository } from './repository';

/** Query keys of published reviews; they change only when a review is published or edited. */
export const publishedReviewKeys = {
  all: ['published-reviews'] as const,
  list: (filter: ReviewFilter) =>
    [...publishedReviewKeys.all, 'list', normalizeFilter(filter)] as const,
  detail: (slug: string) => [...publishedReviewKeys.all, 'detail', slug] as const,
  related: (slug: string) => [...publishedReviewKeys.all, 'related', slug] as const,
};

/** Query options for published reviews read through `repository`. */
export const publishedReviewQueries = {
  /** The list in pages; the facets of every page count the whole filtered list. */
  list: (repository: PublishedReviewRepository, filter: ReviewFilter) =>
    infiniteQueryOptions({
      queryKey: publishedReviewKeys.list(filter),
      queryFn: ({ pageParam }) => repository.list(normalizeFilter(filter), pageParam),
      initialPageParam: null as string | null,
      getNextPageParam: (page) => page.next_cursor,
      // The list and its counts stay on screen while another filter loads.
      placeholderData: keepPreviousData,
    }),
  detail: (repository: PublishedReviewRepository, slug: string) =>
    queryOptions({
      queryKey: publishedReviewKeys.detail(slug),
      queryFn: () => repository.get(slug),
    }),
  related: (repository: PublishedReviewRepository, slug: string) =>
    queryOptions({
      queryKey: publishedReviewKeys.related(slug),
      queryFn: () => repository.related(slug),
    }),
};
