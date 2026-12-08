import type { ReactNode } from 'react';

import { getErrorMessage } from '@/shared/api';
import { Button } from '@/shared/ui';

import type { SaveStatus as Status } from '../model/draft-store';

import styles from './save-status.module.css';

export interface SaveStatusProps {
  readonly status: Status;
  readonly error: unknown;
  readonly onRetry: () => void;
}

/** "Saving…", "Saved", or the save error with a retry. */
export function SaveStatus({ status, error, onRetry }: SaveStatusProps): ReactNode {
  if (status === 'error') {
    return (
      <span role="alert" className={styles.error} title={getErrorMessage(error)}>
        Not saved
        <Button variant="ghost" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </span>
    );
  }
  const text = { idle: '', pending: 'Saving…', saving: 'Saving…', saved: 'Saved' }[status];
  return (
    <span role="status" className={styles.status}>
      {text}
    </span>
  );
}
