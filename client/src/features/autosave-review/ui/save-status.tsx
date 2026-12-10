import type { ReactNode } from 'react';

import { getErrorMessage } from '@/shared/api';
import { Button } from '@/shared/ui';

import type { SaveStatus as Status } from '../model/draft-store';

import styles from './save-status.module.css';

export interface SaveStatusProps {
  readonly status: Status;
  readonly error: unknown;
  readonly onRetry: () => void;
  /** Uses the colors of the dark review header. */
  readonly onSpine?: boolean;
}

/** "Saving…", "Saved", or the save error with a retry. */
export function SaveStatus({
  status,
  error,
  onRetry,
  onSpine = false,
}: SaveStatusProps): ReactNode {
  if (status === 'error') {
    return (
      <span
        role="alert"
        data-selectable
        className={styles.error}
        data-on-spine={onSpine ? '' : undefined}
        title={getErrorMessage(error)}
      >
        Not saved
        <Button variant={onSpine ? 'spine' : 'ghost'} size="sm" onClick={onRetry}>
          Retry
        </Button>
      </span>
    );
  }
  const text = { idle: '', pending: 'Saving…', saving: 'Saving…', saved: 'Saved' }[status];
  return (
    <span
      role="status"
      data-selectable
      className={styles.status}
      data-on-spine={onSpine ? '' : undefined}
    >
      {text}
    </span>
  );
}
