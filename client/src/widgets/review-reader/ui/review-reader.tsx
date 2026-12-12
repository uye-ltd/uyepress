import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { ReactNode } from 'react';

import {
  publishedReviewKeys,
  PublishedReviewNotFoundError,
  publishedReviewQueries,
  usePublishedReviewRepository,
} from '@/entities/published-review';
import type { PublishedReview, ReviewFilter } from '@/entities/published-review';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Panel, Skeleton } from '@/shared/ui';

import { useNeighbours } from '../model/use-neighbours';

import { MoreLikeThis } from './more-like-this';
import { ReaderHeader } from './reader-header';
import { ReviewBody } from './review-body';
import { ReviewPager } from './review-pager';

import styles from './review-reader.module.css';

export interface ReviewReaderProps {
  /** Slug of the review, or the ID of an old link. */
  readonly slug: string;
  /** The list as filtered now: its order sets the previous and next review. */
  readonly filter: ReviewFilter;
  readonly onToggleTag: (tag: string) => void;
  readonly getHref: (slug: string) => string;
  readonly onSelect: (slug: string) => void;
  /** Runs when the review answers under another slug, such as for an old ID link. */
  readonly onResolved?: (slug: string) => void;
  /** More header actions for the loaded review, such as `Edit` for the admin. */
  readonly actions?: (review: PublishedReview) => ReactNode;
}

/** A published review: the black header, its text, similar reviews, and the neighbours in the list. */
export function ReviewReader({ slug, ...props }: ReviewReaderProps): ReactNode {
  const repository = usePublishedReviewRepository();
  const queryClient = useQueryClient();
  const review = useQuery(publishedReviewQueries.detail(repository, slug));
  const resolved = review.data?.slug;
  const { onResolved } = props;
  useEffect(() => {
    if (resolved !== undefined && resolved !== slug && review.data !== undefined) {
      queryClient.setQueryData(publishedReviewKeys.detail(resolved), review.data);
      onResolved?.(resolved);
    }
  }, [queryClient, resolved, slug, review.data, onResolved]);

  if (review.isPending) {
    return <Skeleton label="Loading the review" lines={10} />;
  }
  if (review.isError) {
    return review.error instanceof PublishedReviewNotFoundError ? (
      <Panel label="Review not found">
        <p className={styles.muted}>This review does not exist or is not published.</p>
      </Panel>
    ) : (
      <ErrorState
        title="Could not load the review"
        message={getErrorMessage(review.error)}
        onRetry={() => void review.refetch()}
      />
    );
  }
  return <LoadedReview review={review.data} {...props} />;
}

function LoadedReview({
  review,
  filter,
  onToggleTag,
  getHref,
  onSelect,
  actions,
}: Omit<ReviewReaderProps, 'slug' | 'onResolved'> & {
  readonly review: PublishedReview;
}): ReactNode {
  const { previous, next } = useNeighbours(filter, review.slug);
  const titleId = `review-title-${review.id}`;
  return (
    <article className={styles.root} aria-labelledby={titleId}>
      <ReaderHeader review={review} titleId={titleId} actions={actions?.(review)} />
      <ReviewBody review={review} selectedTags={filter.tags ?? []} onToggleTag={onToggleTag} />
      <MoreLikeThis slug={review.slug} getHref={getHref} onSelect={onSelect} />
      <ReviewPager previous={previous} next={next} getHref={getHref} onSelect={onSelect} />
    </article>
  );
}
