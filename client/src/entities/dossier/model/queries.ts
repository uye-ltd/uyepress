import { queryOptions } from '@tanstack/react-query';

import type { DossierRepository } from './repository';

/** Query keys for dossiers; invalidate `dossierKeys.detail(reviewId)` after a lookup completes. */
export const dossierKeys = {
  all: ['dossiers'] as const,
  detail: (reviewId: string) => [...dossierKeys.all, reviewId] as const,
};

/** Query options for dossiers read through `repository`. */
export const dossierQueries = {
  detail: (repository: DossierRepository, reviewId: string) =>
    queryOptions({
      queryKey: dossierKeys.detail(reviewId),
      queryFn: () => repository.get(reviewId),
      // A dossier changes only when a lookup runs again, which invalidates it.
      staleTime: Number.POSITIVE_INFINITY,
    }),
};
