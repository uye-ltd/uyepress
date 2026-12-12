import type { ReactNode } from 'react';

import type { Review } from '@/entities/review';
import { getErrorMessage } from '@/shared/api';
import { ConfirmDialog, useToast } from '@/shared/ui';

import { useDeleteReview } from '../model/use-delete-review';

export interface DeleteReviewButtonProps {
  readonly review: Review;
  /** Runs after the review is deleted, for example to leave its page. */
  readonly onDeleted: () => void;
  /** Runs as soon as the review is deleted, before the page reacts to it. */
  readonly onRemoved?: (id: string) => void;
  /** Draws the button for the dark review header. */
  readonly onSpine?: boolean;
}

/** Button that deletes a review after confirmation. */
export function DeleteReviewButton({
  review,
  onDeleted,
  onRemoved,
  onSpine = false,
}: DeleteReviewButtonProps): ReactNode {
  const deleteReview = useDeleteReview(onRemoved);
  const toast = useToast();
  const name = `${review.artist_query} — ${review.album_query}`;
  return (
    <ConfirmDialog
      trigger="Delete"
      triggerLabel="Delete review"
      triggerVariant={onSpine ? 'spine' : 'secondary'}
      triggerDescription={name}
      title="Delete this review?"
      description={`${name} will be deleted with its dossier and covers.`}
      confirmLabel="Delete"
      onConfirm={() =>
        deleteReview.mutateAsync(review.id).then(onDeleted, (error: unknown) => {
          toast.show({
            title: 'Could not delete the review',
            description: getErrorMessage(error),
            type: 'error',
          });
        })
      }
    />
  );
}
