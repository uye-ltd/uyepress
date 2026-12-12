import { useInfiniteQuery } from '@tanstack/react-query';

import { publishedReviewQueries, usePublishedReviewRepository } from '@/entities/published-review';
import type { PublishedReviewCard, ReviewFilter } from '@/entities/published-review';

/** The reviews before and after `slug` in the list as it is filtered and ordered now. */
export function useNeighbours(
  filter: ReviewFilter,
  slug: string,
): { previous: PublishedReviewCard | undefined; next: PublishedReviewCard | undefined } {
  const list = useInfiniteQuery(
    publishedReviewQueries.list(usePublishedReviewRepository(), filter),
  );
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const index = items.findIndex((item) => item.slug === slug);
  if (index === -1) {
    return { previous: undefined, next: undefined };
  }
  return { previous: items[index - 1], next: items[index + 1] };
}
