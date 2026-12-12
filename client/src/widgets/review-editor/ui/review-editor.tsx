import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { ReviewNotFoundError, reviewQueries, useReviewRepository } from '@/entities/review';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Spinner } from '@/shared/ui';

import { LoadedEditor } from './loaded-editor';

export interface ReviewEditorProps {
  readonly reviewId: string;
  /** Runs after the review is deleted. */
  readonly onDeleted: () => void;
}

/** Editor of one review: header with the cover, publishing, post, and tech part, saved in the background. */
export function ReviewEditor({ reviewId, onDeleted }: ReviewEditorProps): ReactNode {
  const repository = useReviewRepository();
  const review = useQuery(reviewQueries.detail(repository, reviewId));

  if (review.isPending) {
    return <Spinner label="Loading review" />;
  }
  if (review.error instanceof ReviewNotFoundError) {
    return <ErrorState title="Review not found" message="It may have been deleted." />;
  }
  // A failed background refetch keeps its data: show the error only when there is none.
  if (review.isError && review.data === undefined) {
    return (
      <ErrorState
        title="Could not load the review"
        message={getErrorMessage(review.error)}
        onRetry={() => void review.refetch()}
      />
    );
  }
  return <LoadedEditor key={review.data.id} review={review.data} onDeleted={onDeleted} />;
}
