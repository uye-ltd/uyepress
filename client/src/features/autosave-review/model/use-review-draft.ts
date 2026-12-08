import { useEffect } from 'react';

import type { PostMode, Review, ReviewBody, TechPart } from '@/entities/review';

import { useDraftStore } from './draft-store';
import type { ReviewDraft, SaveStatus } from './draft-store';
import { useDraftSaver } from './saver-context';

/** Editable state of one review and setters that save it in the background. */
export interface ReviewDraftHandle {
  readonly body: ReviewBody | null;
  readonly tech: TechPart;
  readonly postMode: PostMode;
  /** Key for the body editor; changes when the body is reloaded from the server. */
  readonly bodyKey: string;
  readonly status: SaveStatus;
  readonly error: unknown;
  readonly setBody: (body: ReviewBody) => void;
  readonly setTech: (tech: TechPart) => void;
  readonly updateTech: (change: (tech: TechPart) => TechPart) => void;
  readonly setPostMode: (mode: PostMode) => void;
  readonly retry: () => void;
  /** Saves pending changes now; resolves to whether the server has every edit. */
  readonly flush: () => Promise<boolean>;
}

/**
 * Returns the local draft of `review`, loading server data when nothing local is pending, and
 * saves pending changes when another review is opened.
 */
export function useReviewDraft(review: Review): ReviewDraftHandle {
  const saver = useDraftSaver();
  const hydrate = useDraftStore((state) => state.hydrate);
  const stored: ReviewDraft | undefined = useDraftStore((state) => state.drafts[review.id]);
  const { id } = review;

  useEffect(() => {
    hydrate(review);
  }, [hydrate, review]);

  useEffect(
    () => () => {
      void saver.flush(id);
    },
    [saver, id],
  );

  const draft = stored ?? {
    body: review.body,
    tech: review.tech,
    post_mode: review.post_mode,
    bodyVersion: 0,
    status: 'idle' as const,
    error: undefined,
  };
  return {
    body: draft.body,
    tech: draft.tech,
    postMode: draft.post_mode,
    bodyKey: `${id}:${String(draft.bodyVersion)}`,
    status: draft.status,
    error: draft.error,
    setBody: (body) => {
      saver.change(id, { body });
    },
    setTech: (tech) => {
      saver.change(id, { tech });
    },
    updateTech: (change) => {
      const current = useDraftStore.getState().drafts[id]?.tech ?? review.tech;
      saver.change(id, { tech: change(current) });
    },
    setPostMode: (mode) => {
      saver.change(id, { post_mode: mode });
      void saver.flush(id);
    },
    retry: () => {
      void saver.flush(id);
    },
    flush: async () => {
      await saver.flush(id);
      const current = useDraftStore.getState().drafts[id];
      return current === undefined || (current.dirty.length === 0 && current.status !== 'error');
    },
  };
}
