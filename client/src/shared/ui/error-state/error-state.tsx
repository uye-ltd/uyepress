import type { ReactNode } from 'react';

import { Button } from '../button';

import styles from './error-state.module.css';

export interface ErrorStateProps {
  readonly title: string;
  readonly message?: string | undefined;
  readonly onRetry?: (() => void) | undefined;
  /** Name of the retry button. */
  readonly retryLabel?: string;
}

/** Alert that explains a failure and optionally offers a retry. */
export function ErrorState({
  title,
  message,
  onRetry,
  retryLabel = 'Try again',
}: ErrorStateProps): ReactNode {
  return (
    <div role="alert" className={styles.root}>
      <p className={styles.title} data-selectable>
        {title}
      </p>
      {message !== undefined && (
        <p className={styles.message} data-selectable>
          {message}
        </p>
      )}
      {onRetry !== undefined && (
        <Button variant="secondary" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
