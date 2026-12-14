import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import {
  reviewQueries,
  useRenderedPost,
  useReviewRepository,
  useStatusSync,
} from '@/entities/review';
import type { RenderedPost, Review } from '@/entities/review';
import { useReviewDraft } from '@/features/autosave-review';
import { ReviewBodyEditor } from '@/features/edit-review-body';
import { PublishControls } from '@/features/publish-review';
import { useAutoLookup, useLookupSync } from '@/features/refresh-lookup';
import { Panel } from '@/shared/ui';

import { isPostModeLocked } from '../model/post-modes';

import { ArchiveParts } from './archive-parts';
import { ArchiveTexts } from './archive-texts';
import { PostModeControl } from './post-mode-control';
import { ReviewCover } from './review-cover';
import { ReviewHeader } from './review-header';
import { ReviewMeta } from './review-meta';
import { TechSection } from './tech-section';

import styles from './review-editor.module.css';

function isSaving(status: string): boolean {
  return status === 'pending' || status === 'saving' || status === 'error';
}

function readyPost(rendered: ReturnType<typeof useRenderedPost>): RenderedPost | undefined {
  return rendered.stale || rendered.error !== null ? undefined : rendered.post;
}

function shouldLoadSuggestions(review: Review): boolean {
  return review.lookup_status === 'done' && (review.archive?.parts?.length ?? 0) < 2;
}

/** The editor of a loaded review: header, publishing, post, and tech part over one draft. */
export function LoadedEditor({
  review,
  onDeleted,
}: {
  readonly review: Review;
  readonly onDeleted: () => void;
}): ReactNode {
  const repository = useReviewRepository();
  const draft = useReviewDraft(review);
  const archived = review.status === 'archive';
  const suggestions = useQuery({
    ...reviewQueries.tagSuggestions(repository, review.id),
    enabled: shouldLoadSuggestions(review),
  });
  useLookupSync(review.id, review.lookup_status);
  useStatusSync(review.id, review.status);
  useAutoLookup(review);
  const rendered = useRenderedPost(
    {
      body: draft.body,
      tech: draft.tech,
      post_mode: draft.postMode,
      cover_id: review.cover_id,
      review_id: review.id,
    },
    undefined,
    !archived,
  );
  const titleId = `review-title-${review.id}`;

  return (
    <article className={styles.root} aria-labelledby={titleId}>
      <ReviewHeader
        review={review}
        tech={draft.tech}
        titleId={titleId}
        cover={<ReviewCover review={review} tech={draft.tech} readOnly={archived} />}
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

      {!archived && (
        <PublishControls
          review={review}
          post={readyPost(rendered)}
          hasPendingEdits={isSaving(draft.status)}
          saveDraft={draft.flush}
        />
      )}

      {archived ? (
        <>
          <ArchiveParts review={review} />
          <ArchiveTexts review={review} />
        </>
      ) : (
        <Panel label="Review post">
          <ReviewBodyEditor
            key={draft.bodyKey}
            initialBody={draft.body}
            onChange={draft.setBody}
            toolbarEnd={
              <PostModeControl
                value={draft.postMode}
                onChange={draft.setPostMode}
                disabled={isPostModeLocked(review, draft.postMode)}
              />
            }
          />
        </Panel>
      )}

      <TechSection
        review={review}
        tech={draft.tech}
        suggestions={suggestions.data ?? []}
        onChange={draft.setTech}
      />
    </article>
  );
}
