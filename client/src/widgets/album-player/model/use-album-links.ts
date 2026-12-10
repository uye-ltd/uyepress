import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { reviewQueries, useReviewRepository } from '@/entities/review';
import { useDraftTech } from '@/features/autosave-review';
import { useDebouncedValue } from '@/shared/lib/react';

import { findAlbumLinks } from './album-links';
import type { AlbumLinks } from './album-links';

/** Wait after the last edit of a link, so a half-typed URL is not requested. */
const LINK_DELAY_MS = 700;

interface ReviewLinks {
  readonly reviewId: string;
  /** Null until the review loads. */
  readonly links: AlbumLinks | null;
}

/** Album links of a review as it is being edited; null until the review loads. */
export function useAlbumLinks(reviewId: string): AlbumLinks | null {
  const review = useQuery(reviewQueries.detail(useReviewRepository(), reviewId));
  const tech = useDraftTech(reviewId) ?? review.data?.tech;
  const draft: ReviewLinks = {
    reviewId,
    links: tech === undefined ? null : findAlbumLinks(tech),
  };
  // A string key keeps the debounce from restarting when equal links are a new object.
  const key = JSON.stringify(draft);
  const settledKey = useDebouncedValue(key, LINK_DELAY_MS);
  const settled = JSON.parse(settledKey) as ReviewLinks;
  // Links of another review, or of one that had not loaded, are not worth waiting for.
  const shown = settled.reviewId === reviewId && settled.links !== null ? settledKey : key;
  return useMemo(() => (JSON.parse(shown) as ReviewLinks).links, [shown]);
}
