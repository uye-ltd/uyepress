import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import {
  ReviewNotFoundError,
  reviewQueries,
  useRenderedPost,
  useReviewRepository,
} from '@/entities/review';
import type { Review } from '@/entities/review';
import { useReviewDraft } from '@/features/autosave-review';
import { ReviewBodyEditor } from '@/features/edit-review-body';
import { PublishControls } from '@/features/publish-review';
import { useLookupSync } from '@/features/refresh-lookup';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Panel, Spinner } from '@/shared/ui';

import { PostModeControl } from './post-mode-control';
import { ReviewCover } from './review-cover';
import { ReviewHeader } from './review-header';
import { ReviewMeta } from './review-meta';
import { TechSection } from './tech-section';

import styles from './review-editor.module.css';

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
  const titleId = `review-title-${review.id}`;

  return (
    <article className={styles.root} aria-labelledby={titleId}>
      <ReviewHeader
        review={review}
        tech={draft.tech}
        titleId={titleId}
        cover={<ReviewCover review={review} tech={draft.tech} />}
      >
        <ReviewMeta
          review={review}
          post={
            rendered.post === undefined
              ? undefined
              : {
                  length: rendered.post.length,
                  limit: rendered.post.limit,
                  stale: rendered.stale,
                }
          }
          save={{ status: draft.status, error: draft.error, onRetry: draft.retry }}
          onDeleted={onDeleted}
        />
      </ReviewHeader>

      <PublishControls
        review={review}
        post={rendered.stale || rendered.error !== null ? undefined : rendered.post}
        hasPendingEdits={
          draft.status === 'pending' || draft.status === 'saving' || draft.status === 'error'
        }
        saveDraft={draft.flush}
      />

      <Panel label="Review post">
        <ReviewBodyEditor
          key={draft.bodyKey}
          initialBody={draft.body}
          onChange={draft.setBody}
          toolbarEnd={
            <PostModeControl
              value={draft.postMode}
              onChange={draft.setPostMode}
              disabled={review.status === 'published'}
            />
          }
        />
      </Panel>

      <TechSection
        review={review}
        tech={draft.tech}
        suggestions={suggestions.data ?? []}
        onChange={draft.setTech}
      />
    </article>
  );
}
