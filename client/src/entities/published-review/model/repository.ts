import type {
  AlbumSource,
  AlbumTracks,
  PublishedReview,
  PublishedReviewPage,
  RelatedGroup,
  ReviewFilter,
} from './published-review';

/**
 * Port for reading published reviews. Implementations throw `PublishedReviewNotFoundError` for a
 * slug that no published review has. `get` also accepts the ID of a review and answers with it.
 */
export interface PublishedReviewRepository {
  /** One page of the list; `cursor` comes from the previous page. */
  list(filter: ReviewFilter, cursor?: string | null): Promise<PublishedReviewPage>;
  get(slug: string): Promise<PublishedReview>;
  related(slug: string): Promise<RelatedGroup[]>;
  /** Tracks of the review's album on `service`. */
  tracks(slug: string, service: AlbumSource): Promise<AlbumTracks>;
  /** An audio URL of a track; it expires, so never keep it. */
  streamUrl(slug: string, service: AlbumSource, trackId: string): Promise<string>;
}
