import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import type { PublishedReviewPage } from '@/entities/published-review';
import { getErrorMessage } from '@/shared/api';
import { Button, ErrorState, Spinner } from '@/shared/ui';

import { ReaderList } from './reader-list';
import type { ReaderListProps } from './reader-list';

import styles from './reader-sidebar.module.css';

export interface ReaderResultsProps extends Omit<ReaderListProps, 'reviews'> {
  readonly reviews: UseInfiniteQueryResult<InfiniteData<PublishedReviewPage>>;
  /** Whether any filter or search narrows the list. */
  readonly filtered: boolean;
}

/** The list with its loading, failure, and empty states, and `Show more` for the next page. */
export function ReaderResults({ reviews, filtered, ...list }: ReaderResultsProps): ReactNode {
  if (reviews.isPending) {
    return <Spinner label="Loading reviews" />;
  }
  if (reviews.isError) {
    return (
      <ErrorState
        title="Could not load reviews"
        message={getErrorMessage(reviews.error)}
        onRetry={() => void reviews.refetch()}
      />
    );
  }
  const items = reviews.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return (
      <p className={styles.empty}>
        {filtered ? 'No reviews match these filters.' : 'No reviews yet.'}
      </p>
    );
  }
  return (
    <>
      <ReaderList reviews={items} {...list} />
      {reviews.hasNextPage && (
        <Button
          variant="secondary"
          disabled={reviews.isFetchingNextPage}
          onClick={() => void reviews.fetchNextPage()}
        >
          {reviews.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      )}
    </>
  );
}
