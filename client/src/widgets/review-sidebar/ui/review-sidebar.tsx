import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { CoverThumbnail, useCoverRepository } from '@/entities/cover';
import {
  REVIEW_STATUSES,
  ReviewListItem,
  reviewQueries,
  useReviewRepository,
} from '@/entities/review';
import type { Review, ReviewStatus } from '@/entities/review';
import { CreateReviewDialog } from '@/features/create-review';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, SelectField, Spinner, TextField } from '@/shared/ui';

import { moveFocusInList } from '../lib/list-navigation';
import { useDebouncedValue } from '../lib/use-debounced-value';

import styles from './review-sidebar.module.css';

export interface ReviewSidebarProps {
  readonly activeReviewId: string | undefined;
  readonly getHref: (reviewId: string) => string;
  readonly onSelect: (reviewId: string) => void;
  readonly onCreated: (review: Review) => void;
}

type StatusFilter = ReviewStatus | 'all';

const STATUS_OPTIONS: readonly { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  ...REVIEW_STATUSES.map((status) => ({
    value: status,
    label: status.charAt(0).toUpperCase() + status.slice(1),
  })),
];

/** Searchable list of reviews with a status filter and a "New review" button. */
export function ReviewSidebar({
  activeReviewId,
  getHref,
  onSelect,
  onCreated,
}: ReviewSidebarProps): ReactNode {
  const repository = useReviewRepository();
  const covers = useCoverRepository();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const q = useDebouncedValue(search.trim(), 250);
  const reviews = useQuery({
    ...reviewQueries.list(repository, { q, status: status === 'all' ? undefined : status }),
    placeholderData: (previous) => previous,
  });
  const filtered = q !== '' || status !== 'all';

  return (
    <nav className={styles.root} aria-label="Reviews">
      <div className={styles.header}>
        <h2 className={styles.title}>Reviews</h2>
        <CreateReviewDialog onCreated={onCreated} />
      </div>
      <div className={styles.filters}>
        <TextField
          label="Search reviews"
          type="search"
          value={search}
          onChange={setSearch}
          placeholder="Search"
          hideLabel
        />
        <SelectField
          label="Status"
          value={status}
          options={STATUS_OPTIONS}
          onValueChange={setStatus}
          hideLabel
        />
      </div>
      {reviews.isPending ? (
        <Spinner label="Loading reviews" />
      ) : reviews.isError ? (
        <ErrorState
          title="Could not load reviews"
          message={getErrorMessage(reviews.error)}
          onRetry={() => void reviews.refetch()}
        />
      ) : reviews.data.length === 0 ? (
        <p className={styles.empty}>{filtered ? 'No reviews match.' : 'No reviews yet.'}</p>
      ) : (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- arrow keys move focus between the links inside
        <ul className={styles.list} aria-label="Review list" onKeyDown={moveFocusInList}>
          {reviews.data.map((review) => (
            <li key={review.id}>
              <ReviewListItem
                review={review}
                href={getHref(review.id)}
                active={review.id === activeReviewId}
                onSelect={onSelect}
                thumbnail={
                  <CoverThumbnail
                    src={review.cover_id === null ? null : covers.thumbnailUrl(review.cover_id)}
                    alt=""
                  />
                }
              />
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}
