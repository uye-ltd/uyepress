import type { ReactNode } from 'react';

import styles from './reference-panel.module.css';

/** Quiet line for a tab with nothing in it. */
export function Empty({ children }: { readonly children: ReactNode }): ReactNode {
  return <p className={styles.empty}>{children}</p>;
}
