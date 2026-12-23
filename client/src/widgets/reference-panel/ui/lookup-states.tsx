import type { ReactNode } from 'react';

import type { Review } from '@/entities/review';
import { useRefreshLookup } from '@/features/refresh-lookup';
import { getErrorMessage } from '@/shared/api';
import { Button, ErrorState, Skeleton, Spinner } from '@/shared/ui';

import styles from './reference-panel.module.css';

/** Progress of a running lookup. */
export function LookupProgress({ review }: { readonly review: Review }): ReactNode {
  return (
    <div className={styles.state}>
      <p className={styles.muted} data-selectable>
        Looking up {review.artist_query} — {review.album_query}…
      </p>
      <Skeleton label="Looking up the dossier" lines={8} />
    </div>
  );
}

/** The failed lookup with its error and, unless the card is archived, an immediate retry. */
export function LookupFailed({ review }: { readonly review: Review }): ReactNode {
  const refresh = useRefreshLookup(review.id);
  return (
    <ErrorState
      title="Lookup failed"
      message={
        refresh.isError ? getErrorMessage(refresh.error) : (review.lookup_error ?? undefined)
      }
      retryLabel="Retry"
      onRetry={
        review.status === 'archive'
          ? undefined
          : () => {
              refresh.mutate();
            }
      }
    />
  );
}

/** Empty state of a review without a dossier; unless it is archived, a button starts the lookup. */
export function NoDossier({ review }: { readonly review: Review }): ReactNode {
  const refresh = useRefreshLookup(review.id);
  return (
    <div className={styles.empty}>
      <p>No dossier yet.</p>
      {refresh.isError && (
        <p role="alert" data-selectable>
          {getErrorMessage(refresh.error)}
        </p>
      )}
      {review.status !== 'archive' && (
        <Button
          variant="secondary"
          disabled={refresh.isPending}
          onClick={() => {
            refresh.mutate();
          }}
        >
          {refresh.isPending ? <Spinner label="Looking up" size="sm" /> : null}
          Look up
        </Button>
      )}
    </div>
  );
}
