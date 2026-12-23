import type { Review, ReviewSummary } from './review';

/** The list row of a review, with the fallbacks the server applies. */
export function toReviewSummary(review: Review): ReviewSummary {
  const { tech } = review;
  return {
    id: review.id,
    artist: tech.artist || review.artist_query,
    album: tech.title || review.album_query,
    status: review.status,
    lookup_status: review.lookup_status,
    updated_at: review.updated_at,
    cover_id: review.cover_id,
    year: tech.year ?? null,
    label: tech.label ?? null,
  };
}
