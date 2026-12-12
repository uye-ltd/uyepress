import type { ReactNode } from 'react';

import styles from './empty-note.module.css';

/** Quiet line for a tab with nothing in it. */
export function EmptyNote({ children }: { readonly children: ReactNode }): ReactNode {
  return <p className={styles.empty}>{children}</p>;
}
