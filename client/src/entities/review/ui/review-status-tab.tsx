import type { ReactNode } from 'react';

import type { ReviewStatus } from '../model/review';
import { STATUS_LABELS } from '../model/status-labels';

import styles from './review-status-tab.module.css';

/** Small tab on the top edge of a review card that names its status. */
export function ReviewStatusTab({
  status,
  selected,
}: {
  readonly status: ReviewStatus;
  readonly selected: boolean;
}): ReactNode {
  return (
    <span className={styles.tab} data-selected={selected ? '' : undefined}>
      {STATUS_LABELS[status]}
    </span>
  );
}
