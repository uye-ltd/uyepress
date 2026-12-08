import type { MouseEvent, ReactNode } from 'react';

import { Spinner } from '@/shared/ui';

import { isLookupActive } from '../model/review';
import type { ReviewSummary } from '../model/review';

import { ReviewStatusBadge } from './review-status-badge';

import styles from './review-list-item.module.css';

export interface ReviewListItemProps {
  readonly review: ReviewSummary;
  readonly href: string;
  readonly active: boolean;
  /** Cover thumbnail, rendered by the caller. */
  readonly thumbnail: ReactNode;
  readonly onSelect: (id: string) => void;
}

/** Link to a review in a list: cover, artist and album, status, and lookup progress. */
export function ReviewListItem({
  review,
  href,
  active,
  thumbnail,
  onSelect,
}: ReviewListItemProps): ReactNode {
  const select = (event: MouseEvent<HTMLAnchorElement>): void => {
    // Modified clicks keep the browser's behavior, such as opening a new tab.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onSelect(review.id);
  };
  return (
    <a
      href={href}
      className={styles.item}
      aria-current={active ? 'page' : undefined}
      onClick={select}
    >
      <span className={styles.thumb}>{thumbnail}</span>
      <span className={styles.text}>
        <span className={styles.artist}>{review.artist}</span>
        <span className={styles.album}>{review.album}</span>
      </span>
      <span className={styles.meta}>
        {isLookupActive(review.lookup_status) ? (
          <Spinner label="Looking up" size="sm" />
        ) : (
          review.lookup_status === 'failed' && (
            <span className={styles.failed} title="Lookup failed">
              !
            </span>
          )
        )}
        <ReviewStatusBadge status={review.status} />
      </span>
    </a>
  );
}
