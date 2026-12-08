import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import {
  isLookupActive,
  PostLengthCounter,
  ReviewNotFoundError,
  reviewQueries,
  ReviewStatusBadge,
  useRenderedPost,
  useReviewRepository,
} from '@/entities/review';
import type { PostMode, Review } from '@/entities/review';
import { SaveStatus, useReviewDraft } from '@/features/autosave-review';
import { DeleteReviewButton } from '@/features/delete-review';
import { ReviewBodyEditor } from '@/features/edit-review-body';
import { TechPartForm } from '@/features/edit-tech-part';
import { CoverPicker } from '@/features/pick-cover';
import { PublishControls } from '@/features/publish-review';
import { RefreshLookupButton, useLookupSync } from '@/features/refresh-lookup';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, SegmentedControl, Spinner } from '@/shared/ui';

import styles from './review-editor.module.css';

export interface ReviewEditorProps {
  readonly reviewId: string;
  /** Runs after the review is deleted. */
  readonly onDeleted: () => void;
}

const POST_MODES = [
  {
    value: 'caption',
    label: 'Photo + caption',
    description: 'Cover photo with a caption up to 1024 characters',
  },
  {
    value: 'text',
    label: 'Text',
    description: 'Text up to 4096 characters with the cover as a link preview',
  },
] as const satisfies readonly { value: PostMode; label: string; description: string }[];

/** Editor of one review: cover, post mode, body, and tech part, saved in the background. */
export function ReviewEditor({ reviewId, onDeleted }: ReviewEditorProps): ReactNode {
  const repository = useReviewRepository();
  const review = useQuery(reviewQueries.detail(repository, reviewId));

  if (review.isPending) {
    return <Spinner label="Loading review" />;
  }
  if (review.isError) {
    return review.error instanceof ReviewNotFoundError ? (
      <ErrorState title="Review not found" message="It may have been deleted." />
    ) : (
      <ErrorState
        title="Could not load the review"
        message={getErrorMessage(review.error)}
        onRetry={() => void review.refetch()}
      />
    );
  }
  return <LoadedEditor review={review.data} onDeleted={onDeleted} />;
}

function LoadedEditor({
  review,
  onDeleted,
}: {
  readonly review: Review;
  readonly onDeleted: () => void;
}): ReactNode {
  const repository = useReviewRepository();
  const draft = useReviewDraft(review);
  const lookupActive = isLookupActive(review.lookup_status);
  const suggestions = useQuery({
    ...reviewQueries.tagSuggestions(repository, review.id),
    enabled: review.lookup_status === 'done',
  });
  useLookupSync(review.id, review.lookup_status);
  const rendered = useRenderedPost({
    body: draft.body,
    tech: draft.tech,
    post_mode: draft.postMode,
    cover_id: review.cover_id,
  });
  const published = review.status === 'published';

  return (
    <article className={styles.root} aria-labelledby={`review-title-${review.id}`}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h1 id={`review-title-${review.id}`} className={styles.title}>
            {review.artist_query} — {review.album_query}
          </h1>
          <ReviewStatusBadge status={review.status} />
        </div>
        <div className={styles.actions}>
          {rendered.post !== undefined && (
            <PostLengthCounter
              length={rendered.post.length}
              limit={rendered.post.limit}
              stale={rendered.stale}
            />
          )}
          <SaveStatus status={draft.status} error={draft.error} onRetry={draft.retry} />
          <DeleteReviewButton review={review} onDeleted={onDeleted} />
        </div>
      </header>

      <PublishControls
        review={review}
        post={rendered.stale || rendered.error !== null ? undefined : rendered.post}
        hasPendingEdits={
          draft.status === 'pending' || draft.status === 'saving' || draft.status === 'error'
        }
        saveDraft={draft.flush}
      />

      <CoverPicker reviewId={review.id} selectedId={review.cover_id} />

      <div className={styles.toolbarRow}>
        <SegmentedControl
          label="Post format"
          value={draft.postMode}
          options={POST_MODES}
          onValueChange={draft.setPostMode}
          // Telegram cannot change a post's format once it is sent.
          disabled={published}
        />
        <RefreshLookupButton review={review} />
      </div>

      <ReviewBodyEditor key={draft.bodyKey} initialBody={draft.body} onChange={draft.setBody} />

      <section className={styles.tech} aria-label="Tech part">
        {lookupActive && (
          <p className={styles.hint} role="status">
            The tech part fills in when the lookup finishes.
          </p>
        )}
        <TechPartForm
          tech={draft.tech}
          techAuto={review.tech_auto}
          suggestions={suggestions.data ?? []}
          disabled={lookupActive}
          onChange={draft.setTech}
        />
      </section>
    </article>
  );
}
