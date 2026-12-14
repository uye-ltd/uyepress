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
  // A failed background refetch keeps its data and the panel.
  if (review.data === undefined || (review.data.archive?.parts?.length ?? 0) > 1) {
    return null;
  }
  return <ReviewReference review={review.data} />;
}

function ReviewReference({ review }: { readonly review: Review }): ReactNode {
  const repository = useDossierRepository();
  // The server keeps the stored dossier while a refresh runs or fails; `tech_auto` marks that one exists.
  const stored = review.lookup_status === 'done' || review.tech_auto !== null;
  const dossier = useQuery({ ...dossierQueries.detail(repository, review.id), enabled: stored });
  const lookupState = isLookupActive(review.lookup_status) ? (
    <LookupProgress review={review} />
  ) : review.lookup_status === 'failed' ? (
    <LookupFailed review={review} />
  ) : null;

  if (dossier.data !== undefined) {
    return (
      <>
        {lookupState}
        <DossierTabs review={review} dossier={dossier.data} />
      </>
    );
  }
  if (lookupState !== null) {
    return lookupState;
  }
  if (dossier.isPending) {
    return <Skeleton label="Loading the dossier" lines={8} />;
  }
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
