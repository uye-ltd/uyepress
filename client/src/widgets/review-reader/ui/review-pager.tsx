import type { MouseEvent, ReactNode } from 'react';

import type { PublishedReviewCard } from '@/entities/published-review';
import { ButtonLink } from '@/shared/ui';

import styles from './review-reader.module.css';

export interface ReviewPagerProps {
  readonly previous: PublishedReviewCard | undefined;
  readonly next: PublishedReviewCard | undefined;
  readonly getHref: (slug: string) => string;
  readonly onSelect: (slug: string) => void;
}

/** Longest record name on a pager button; the buttons share one row. */
const NAME_LENGTH = 34;

function PagerLink({
  review,
  rel,
  getHref,
  onSelect,
}: {
  readonly review: PublishedReviewCard;
  readonly rel: 'prev' | 'next';
} & Pick<ReviewPagerProps, 'getHref' | 'onSelect'>): ReactNode {
  const full = `${review.artist} — ${review.title}`;
  const name = full.length > NAME_LENGTH ? `${full.slice(0, NAME_LENGTH - 1).trimEnd()}…` : full;
  const open = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onSelect(review.slug);
  };
  return (
    <ButtonLink
      variant="secondary"
      render={<a href={getHref(review.slug)} rel={rel} title={full} onClick={open} />}
    >
      {rel === 'prev' ? `← ${name}` : `${name} →`}
    </ButtonLink>
  );
}

/** Links to the reviews before and after this one in the current list. */
export function ReviewPager({ previous, next, getHref, onSelect }: ReviewPagerProps): ReactNode {
  if (previous === undefined && next === undefined) {
    return null;
  }
  return (
    <nav className={styles.pager} aria-label="Previous and next reviews">
      {previous === undefined ? (
        <span />
      ) : (
        <PagerLink review={previous} rel="prev" getHref={getHref} onSelect={onSelect} />
      )}
      {next !== undefined && (
        <PagerLink review={next} rel="next" getHref={getHref} onSelect={onSelect} />
      )}
    </nav>
  );
}
