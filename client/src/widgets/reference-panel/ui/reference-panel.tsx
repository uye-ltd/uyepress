import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { DossierNotFoundError, dossierQueries, useDossierRepository } from '@/entities/dossier';
import { isLookupActive, reviewQueries, useReviewRepository } from '@/entities/review';
import type { Review } from '@/entities/review';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Skeleton } from '@/shared/ui';

import { DossierTabs } from './dossier-tabs';
import { LookupFailed, LookupProgress, NoDossier } from './lookup-states';

/** Reference panel of a review: its deadwax dossier in tabs, or the lookup progress. */
export function ReferencePanel({ reviewId }: { readonly reviewId: string }): ReactNode {
  const repository = useReviewRepository();
  const review = useQuery(reviewQueries.detail(repository, reviewId));
  if (review.isPending) {
    return <Skeleton label="Loading reference" lines={6} />;
  }
  if (review.isError) {
    return null;
  }
  return <ReviewReference review={review.data} />;
}

function ReviewReference({ review }: { readonly review: Review }): ReactNode {
  const repository = useDossierRepository();
  const done = review.lookup_status === 'done';
  const dossier = useQuery({ ...dossierQueries.detail(repository, review.id), enabled: done });

  if (isLookupActive(review.lookup_status)) {
    return <LookupProgress review={review} />;
  }
  if (review.lookup_status === 'failed') {
    return <LookupFailed review={review} />;
  }
  if (dossier.isPending) {
    return <Skeleton label="Loading the dossier" lines={8} />;
  }
  if (dossier.isError) {
    return dossier.error instanceof DossierNotFoundError ? (
      <NoDossier review={review} />
    ) : (
      <ErrorState
        title="Could not load the dossier"
        message={getErrorMessage(dossier.error)}
        onRetry={() => void dossier.refetch()}
      />
    );
  }
  return <DossierTabs review={review} dossier={dossier.data} />;
}
