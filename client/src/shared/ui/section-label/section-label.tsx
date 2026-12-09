import type { ReactNode } from 'react';

import styles from './section-label.module.css';

export interface SectionLabelProps {
  readonly children: ReactNode;
}

/** Small uppercase caption for a row or a group of fields. */
export function SectionLabel({ children }: SectionLabelProps): ReactNode {
  return <span className={styles.label}>{children}</span>;
}
