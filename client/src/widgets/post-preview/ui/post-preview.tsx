import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { coverQueries, useCoverRepository } from '@/entities/cover';
import {
  PostLengthCounter,
  reviewQueries,
  useRenderedPost,
  useReviewRepository,
} from '@/entities/review';
import type { Review } from '@/entities/review';
import { useReviewDraft } from '@/features/autosave-review';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Spinner } from '@/shared/ui';

import { PostCard } from './post-card';
import { ProblemList } from './problem-list';

import styles from './post-preview.module.css';

export interface PostPreviewProps {
  readonly reviewId: string;
}

/** Telegram-like preview of the post as it is being written, with its length and problems. */
export function PostPreview({ reviewId }: PostPreviewProps): ReactNode {
  const repository = useReviewRepository();
  const review = useQuery(reviewQueries.detail(repository, reviewId));
  if (review.isPending) {
    return <Spinner label="Loading preview" />;
  }
  if (review.isError) {
    return (
      <ErrorState
        title="Could not load the review"
        message={getErrorMessage(review.error)}
        onRetry={() => void review.refetch()}
      />
    );
  }
  return <LoadedPreview review={review.data} />;
}

function LoadedPreview({ review }: { readonly review: Review }): ReactNode {
  const draft = useReviewDraft(review);
  const rendered = useRenderedPost({
    body: draft.body,
    tech: draft.tech,
    post_mode: draft.postMode,
    cover_id: review.cover_id,
  });
  const covers = useQuery(coverQueries.list(useCoverRepository(), review.id));
  const coverUrl = covers.data?.find((cover) => cover.id === review.cover_id)?.image_url ?? null;

  if (rendered.post === undefined) {
    return rendered.error === null ? (
      <Spinner label="Rendering the post" />
    ) : (
      <ErrorState title="Could not render the post" message={getErrorMessage(rendered.error)} />
    );
  }
  return (
    <section className={styles.root} aria-label="Post preview" aria-busy={rendered.stale}>
      <div className={styles.meta}>
        <span className={styles.mode}>
          {rendered.post.mode === 'caption' ? 'Photo with caption' : 'Text with link preview'}
        </span>
        <PostLengthCounter
          length={rendered.post.length}
          limit={rendered.post.limit}
          stale={rendered.stale}
        />
      </div>
      {rendered.error !== null && (
        <p className={styles.renderError} role="alert">
          Could not update the preview: {getErrorMessage(rendered.error)}
        </p>
      )}
      <PostCard post={rendered.post} coverUrl={coverUrl} />
      <ProblemList post={rendered.post} />
    </section>
  );
}
