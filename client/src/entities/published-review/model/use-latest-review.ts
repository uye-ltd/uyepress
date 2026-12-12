import { useInfiniteQuery } from '@tanstack/react-query';

import { publishedReviewQueries } from './queries';
import { usePublishedReviewRepository } from './repository-context';

/** The newest published review: its slug, or null when nothing is published; undefined while loading. */
export function useLatestReviewSlug() {
  const list = useInfiniteQuery(publishedReviewQueries.list(usePublishedReviewRepository(), {}));
  const first = list.data?.pages[0]?.items[0];
  return {
    slug: list.data === undefined ? undefined : (first?.slug ?? null),
    error: list.error,
    retry: () => void list.refetch(),
  };
}
