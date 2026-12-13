import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import { dossierQueries, useDossierRepository } from '@/entities/dossier';
import type { Review } from '@/entities/review';

import { claimAutoLookup } from './auto-lookup-store';
import { useRefreshLookup } from './use-refresh-lookup';

/** Age after which the dossier of an opened review is looked up again. */
const DOSSIER_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Starts a lookup in the background, once per review per session, when its last lookup failed or its
 * dossier is older than a week. Failures are silent: the lookup status shows them.
 */
export function useAutoLookup(review: Review): void {
  const { id, lookup_status: status, status: reviewStatus } = review;
  const dossier = useQuery({
    ...dossierQueries.detail(useDossierRepository(), id),
    enabled: status === 'done',
  });
  const { mutate } = useRefreshLookup(id);
  const archived = reviewStatus === 'archive';
  const generatedAt = dossier.isError ? undefined : dossier.data?.generated_at;

  useEffect(() => {
    const failed = status === 'failed';
    const stale =
      status === 'done' &&
      generatedAt !== undefined &&
      Date.now() - new Date(generatedAt).getTime() > DOSSIER_MAX_AGE_MS;
    if (!archived && (failed || stale) && claimAutoLookup(id)) {
      mutate();
    }
  }, [id, status, generatedAt, mutate, archived]);
}
