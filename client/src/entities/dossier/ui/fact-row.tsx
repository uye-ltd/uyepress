import type { ReactNode } from 'react';

import styles from './fact-row.module.css';

export interface FactRowProps {
  readonly label: string;
  readonly children: ReactNode;
  /** Source names or other details under the value. */
  readonly detail?: ReactNode;
}

/** One labelled fact of a dossier, as a term and its description. */
export function FactRow({ label, children, detail }: FactRowProps): ReactNode {
  return (
    <div className={styles.row}>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.value}>
        <span>{children}</span>
        {detail}
      </dd>
    </div>
  );
}
