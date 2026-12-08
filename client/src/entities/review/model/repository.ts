import type {
  RequestOptions,
  Review,
  ReviewListFilter,
  ReviewPatch,
  ReviewSummary,
  TagSuggestion,
} from './review';

/**
 * Port for review storage. The HTTP adapter lives in the `api` segment; tests use the in-memory fake
 * from `@tests/support/review`. Implementations throw `ReviewNotFoundError` for missing reviews and
 * `LookupInProgressError` when a lookup is already queued.
 */
export interface ReviewRepository {
  list(filter?: ReviewListFilter): Promise<ReviewSummary[]>;
  get(id: string): Promise<Review>;
  create(input: { readonly artist: string; readonly album: string }): Promise<Review>;
  update(id: string, patch: ReviewPatch, options?: RequestOptions): Promise<Review>;
  remove(id: string): Promise<void>;
  lookup(id: string): Promise<Review>;
  tagSuggestions(id: string): Promise<TagSuggestion[]>;
}
