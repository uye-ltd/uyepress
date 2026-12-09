import type { MouseEvent, ReactNode } from 'react';

import type { ReviewSummary } from '../model/review';

import { AlbumCaption } from './album-caption';
import { LookupIndicator } from './lookup-indicator';
import { ReviewStatusTab } from './review-status-tab';

import styles from './review-list-item.module.css';

export interface ReviewListItemProps {
  readonly review: ReviewSummary;
  readonly href: string;
  readonly active: boolean;
  /** Cover thumbnail, rendered by the caller. */
  readonly thumbnail: ReactNode;
  readonly onSelect: (id: string) => void;
}

/** Card link to a review in a list: status tab, cover, record caption, and lookup progress. */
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
      <ReviewStatusTab status={review.status} selected={active} />
      <span className={styles.card}>
        <span className={styles.thumb}>{thumbnail}</span>
        <span className={styles.caption}>
          <AlbumCaption
            artist={review.artist}
            album={review.album}
            year={review.year}
            label={review.label}
          />
        </span>
        <LookupIndicator status={review.lookup_status} />
      </span>
    </a>
  );
}
