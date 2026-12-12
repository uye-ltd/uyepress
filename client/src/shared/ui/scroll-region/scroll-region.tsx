import type { ReactNode } from 'react';

import styles from './scroll-region.module.css';

export interface ScrollRegionProps {
  /** Accessible name of the group. */
  readonly label: string;
  readonly children: ReactNode;
}

/** Block that scrolls by itself when its parent is too short, with the keyboard too. */
export function ScrollRegion({ label, children }: ScrollRegionProps): ReactNode {
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- text without controls scrolls by keyboard only when the block takes focus
    <div role="group" aria-label={label} tabIndex={0} className={styles.region}>
      {children}
    </div>
  );
}
