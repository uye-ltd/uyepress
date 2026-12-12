import type { ReactNode } from 'react';

import { PublishedReviewItem } from '@/entities/published-review';
import type { PublishedReviewCard } from '@/entities/published-review';

import styles from './reader-sidebar.module.css';

export interface ReaderListProps {
  readonly reviews: readonly PublishedReviewCard[];
  readonly activeSlug: string | undefined;
  readonly getHref: (slug: string) => string;
  readonly onSelect: (slug: string) => void;
}

/** Published reviews as cards under their publication dates. */
export function ReaderList({ reviews, activeSlug, getHref, onSelect }: ReaderListProps): ReactNode {
  return (
    <ul className={styles.list} aria-label="Review list">
      {reviews.map((review) => (
        <li key={review.id}>
          <PublishedReviewItem
            review={review}
            active={review.slug === activeSlug}
            href={getHref(review.slug)}
            onSelect={() => {
              onSelect(review.slug);
            }}
          />
        </li>
      ))}
    </ul>
  );
}
