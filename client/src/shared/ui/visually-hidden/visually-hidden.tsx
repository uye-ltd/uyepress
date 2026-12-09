import type { ReactNode } from 'react';

import styles from './visually-hidden.module.css';

/** Content kept for assistive technology and hidden on screen. */
export function VisuallyHidden({ children }: { readonly children: ReactNode }): ReactNode {
  return <span className={styles.hidden}>{children}</span>;
}
