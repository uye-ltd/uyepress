import type { ReactNode } from 'react';

import styles from './fact-row.module.css';

export interface FactRowProps {
  readonly label: string;
  readonly children: ReactNode;
  /** Muted line under the value. */
  readonly note?: ReactNode;
  /** Source chips under the value. */
  readonly detail?: ReactNode;
}

/** One ruled row of a dossier: a small label on the left, the value, and its sources below. */
export function FactRow({ label, children, note, detail }: FactRowProps): ReactNode {
  return (
    <div className={styles.row}>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.value}>
        <span className={styles.text} data-selectable>
          {children}
        </span>
        {note !== undefined && (
          <span className={styles.note} data-selectable>
            {note}
          </span>
        )}
        {detail}
      </dd>
    </div>
  );
}
