import type { ReactNode } from 'react';

import styles from './card-tab.module.css';

/** Small tab on the top edge of a review card, such as its status or publication date. */
export function CardTab({
  label,
  selected,
}: {
  readonly label: string;
  readonly selected: boolean;
}): ReactNode {
  return (
    <span className={styles.tab} data-selected={selected ? '' : undefined}>
      {label}
    </span>
  );
}
