import type { ReactNode } from 'react';

import styles from './reference-panel.module.css';

/** Text that opens `url` in a new tab; plain text when there is no URL. */
export function ExternalLink({
  url,
  children,
}: {
  readonly url: string | null | undefined;
  readonly children: ReactNode;
}): ReactNode {
  return url === null || url === undefined ? (
    children
  ) : (
    <a href={url} target="_blank" rel="noreferrer" draggable={false} className={styles.link}>
      {children}
    </a>
  );
}
