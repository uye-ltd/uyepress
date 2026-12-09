import type { ReactNode } from 'react';

import styles from './fact-list.module.css';

/** A ruled list of `FactRow`s. */
export function FactList({ children }: { readonly children: ReactNode }): ReactNode {
  return <dl className={styles.list}>{children}</dl>;
}
