import type { ReactNode } from 'react';

import { Spinner } from '@/shared/ui';

import { isLookupActive } from '../model/review';
import type { LookupStatus } from '../model/review';

import styles from './lookup-indicator.module.css';

/** Spinner while a reference lookup runs, a mark when it failed, nothing otherwise. */
export function LookupIndicator({ status }: { readonly status: LookupStatus }): ReactNode {
  if (isLookupActive(status)) {
    return <Spinner label="Looking up" size="sm" />;
  }
  if (status === 'failed') {
    return (
      <span className={styles.failed} role="img" aria-label="Lookup failed" title="Lookup failed">
        !
      </span>
    );
  }
  return null;
}
