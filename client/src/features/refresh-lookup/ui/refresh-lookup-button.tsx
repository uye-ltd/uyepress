import type { ReactNode } from 'react';

import { isLookupActive } from '@/entities/review';
import type { Review } from '@/entities/review';
import { getErrorMessage } from '@/shared/api';
import { Button, Spinner } from '@/shared/ui';

import { useRefreshLookup } from '../model/use-refresh-lookup';

import styles from './refresh-lookup-button.module.css';

/** Runs the reference lookup again; shows progress and the last failure. */
export function RefreshLookupButton({ review }: { readonly review: Review }): ReactNode {
  const refresh = useRefreshLookup(review.id);
  const active = isLookupActive(review.lookup_status) || refresh.isPending;
  return (
    <div className={styles.root}>
      <Button
        variant="secondary"
        size="sm"
        disabled={active}
        onClick={() => {
          refresh.mutate();
        }}
      >
        {active ? <Spinner label="Looking up" size="sm" /> : null}
        {active ? 'Looking up…' : 'Refresh lookup'}
      </Button>
      {refresh.isError && (
        <p role="alert" className={styles.error}>
          {getErrorMessage(refresh.error)}
        </p>
      )}
      {!active && review.lookup_status === 'failed' && (
        <p role="alert" className={styles.error}>
          Lookup failed{review.lookup_error === null ? '' : `: ${review.lookup_error}`}
        </p>
      )}
    </div>
  );
}
