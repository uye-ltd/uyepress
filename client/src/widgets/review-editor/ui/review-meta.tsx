import type { ReactNode } from 'react';

import { PostLengthCounter, ReviewStatusBadge } from '@/entities/review';
import type { Review } from '@/entities/review';
import { SaveStatus, useDiscardDraft } from '@/features/autosave-review';
import type { SaveStatusProps } from '@/features/autosave-review';
import { DeleteReviewButton } from '@/features/delete-review';

import styles from './review-meta.module.css';

export interface ReviewMetaProps {
  readonly review: Review;
  /** Length of the rendered post; `undefined` until the first render. */
  readonly post:
    { readonly length: number; readonly limit: number; readonly stale: boolean } | undefined;
  readonly save: Pick<SaveStatusProps, 'status' | 'error' | 'onRetry'>;
  readonly onDeleted: () => void;
}

/** Status, post length, save state, and delete action, drawn for the dark header. */
export function ReviewMeta({ review, post, save, onDeleted }: ReviewMetaProps): ReactNode {
  const discardDraft = useDiscardDraft();
  return (
    <div className={styles.meta}>
      <ReviewStatusBadge status={review.status} />
      {post !== undefined && (
        <PostLengthCounter length={post.length} limit={post.limit} stale={post.stale} onSpine />
      )}
      <SaveStatus {...save} onSpine />
      <div className={styles.delete}>
        <DeleteReviewButton
          review={review}
          onDeleted={onDeleted}
          onRemoved={discardDraft}
          onSpine
        />
      </div>
    </div>
  );
}
