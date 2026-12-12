import type { ReactNode } from 'react';

import styles from './skeleton.module.css';

export interface SkeletonProps {
  /** Announced to assistive technology while content loads. */
  readonly label: string;
  readonly lines?: number;
}

/** Placeholder lines shown while content loads. */
export function Skeleton({ label, lines = 3 }: SkeletonProps): ReactNode {
  return (
    <div role="status" aria-label={label} className={styles.root}>
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className={styles.line} />
      ))}
    </div>
  );
}
