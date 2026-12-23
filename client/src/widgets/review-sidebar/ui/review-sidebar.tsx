import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { CoverThumbnail, useCoverRepository } from '@/entities/cover';
import type { Review, ReviewStatus } from '@/entities/review';
import {
  REVIEW_STATUSES,
  ReviewListItem,
  reviewQueries,
  STATUS_LABELS,
  useReviewRepository,
} from '@/entities/review';
import { CreateReviewDialog } from '@/features/create-review';
import { getErrorMessage } from '@/shared/api';
import { useDebouncedValue } from '@/shared/lib/react';
import { ErrorState, Spinner, TextField, ToggleGrid } from '@/shared/ui';

import { countByStatus } from '../lib/count-by-status';
import { emptyMessage } from '../lib/empty-message';
import { moveFocusInList } from '../lib/list-navigation';

import styles from './review-sidebar.module.css';

export interface ReviewSidebarProps {
  readonly activeReviewId: string | undefined;
  readonly getHref: (reviewId: string) => string;
  readonly onSelect: (reviewId: string) => void;
  readonly onCreated: (review: Review) => void;
}

const STATUS_OPTIONS = REVIEW_STATUSES.map((status) => ({
  value: status,
  label: STATUS_LABELS[status],
}));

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
  const [statuses, setStatuses] = useState<readonly ReviewStatus[]>(REVIEW_STATUSES);
  const q = useDebouncedValue(search.trim(), 250);
  const reviews = useQuery({
    ...reviewQueries.list(repository, { q }),
    placeholderData: (previous) => previous,
  });
  const visible = reviews.data?.filter(({ status }) => statuses.includes(status)) ?? [];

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
        <ToggleGrid
          label="Status"
          values={statuses}
          options={STATUS_OPTIONS.map((option) => ({
            ...option,
            count: reviews.data && countByStatus(reviews.data, option.value),
          }))}
          onValuesChange={setStatuses}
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
      ) : visible.length === 0 ? (
        <p className={styles.empty}>
          {emptyMessage({
            noReviews: reviews.data.length === 0 && q === '',
            noStatuses: statuses.length === 0,
          })}
        </p>
      ) : (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- arrow keys move focus between the links inside
        <ul className={styles.list} aria-label="Review list" onKeyDown={moveFocusInList}>
          {visible.map((review) => (
            <li key={review.id} className={styles.row}>
              <ReviewListItem
                record={review}
                tab={STATUS_LABELS[review.status]}
                lookupStatus={review.lookup_status}
                href={getHref(review.id)}
                active={review.id === activeReviewId}
                onSelect={() => {
                  onSelect(review.id);
                }}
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
