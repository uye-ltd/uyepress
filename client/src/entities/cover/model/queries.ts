import { queryOptions } from '@tanstack/react-query';

import type { CoverRepository } from './repository';

/** Query keys for covers; invalidate `coverKeys.list(reviewId)` after an upload or a lookup. */
export const coverKeys = {
  all: ['covers'] as const,
  list: (reviewId: string) => [...coverKeys.all, reviewId] as const,
};

/** Query options for covers read through `repository`. */
export const coverQueries = {
  list: (repository: CoverRepository, reviewId: string) =>
    queryOptions({ queryKey: coverKeys.list(reviewId), queryFn: () => repository.list(reviewId) }),
};
