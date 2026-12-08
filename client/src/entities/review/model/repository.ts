import type {
  PostDraft,
  Publication,
  PublishInput,
  RenderedPost,
  ScheduleInput,
} from './publication';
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
 * `LookupInProgressError` when a lookup is already queued. Publishing methods throw `PublishError`.
 */
export interface ReviewRepository {
  list(filter?: ReviewListFilter): Promise<ReviewSummary[]>;
  get(id: string): Promise<Review>;
  create(input: { readonly artist: string; readonly album: string }): Promise<Review>;
  update(id: string, patch: ReviewPatch, options?: RequestOptions): Promise<Review>;
  remove(id: string): Promise<void>;
  lookup(id: string): Promise<Review>;
  tagSuggestions(id: string): Promise<TagSuggestion[]>;
  /** Renders unsaved values as the Telegram post; problems never throw. */
  render(draft: PostDraft): Promise<RenderedPost>;
  publish(id: string, input: PublishInput): Promise<Review>;
  schedule(id: string, input: ScheduleInput): Promise<Review>;
  unschedule(id: string): Promise<Review>;
  /** Sends the post to a channel as a test without publishing the review. */
  testSend(id: string, channelId: string): Promise<Publication>;
  /** Edits the published message to match the saved review. */
  updatePost(id: string): Promise<Review>;
}
