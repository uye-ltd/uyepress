import type {
  ExtraLink,
  LinkService,
  LinkSlot,
  LookupStatus,
  PostMode,
  Review as ReviewDto,
  ReviewStatus,
  ReviewSummary as ReviewSummaryDto,
  TagSuggestion as TagSuggestionDto,
  TechField,
  TechPart,
} from '@/shared/api';

export type {
  ExtraLink,
  LinkService,
  LinkSlot,
  LookupStatus,
  PostMode,
  ReviewStatus,
  TechField,
  TechPart,
};

/** ProseMirror document of a review body: paragraphs and quotes with Telegram marks. */
export interface ReviewBody {
  readonly type: 'doc';
  readonly content?: readonly BodyNode[];
}

/** Block or inline node of a review body. */
export interface BodyNode {
  readonly type: string;
  readonly content?: readonly BodyNode[];
  readonly text?: string;
  readonly marks?: readonly BodyMark[];
}

/** Inline formatting of a text node; only links carry attributes. */
export interface BodyMark {
  readonly type: string;
  readonly attrs?: { readonly href: string };
}

/** A review with its tech part and lookup state. */
export type Review = Readonly<Omit<ReviewDto, 'body'>> & { readonly body: ReviewBody | null };

/** A review in the list. */
export type ReviewSummary = Readonly<ReviewSummaryDto>;

/** A ranked genre tag of the dossier with its hashtag. */
export type TagSuggestion = Readonly<TagSuggestionDto>;

/** Partial update of a review; omitted fields stay unchanged. */
export interface ReviewPatch {
  readonly body?: ReviewBody | null;
  readonly tech?: TechPart;
  readonly post_mode?: PostMode;
  readonly cover_id?: string | null;
}

/** Filter of the review list. */
export interface ReviewListFilter {
  readonly status?: ReviewStatus | undefined;
  readonly q?: string | undefined;
}

/** Options of a request that must outlive the page, such as a save on unload. */
export interface RequestOptions {
  readonly keepalive?: boolean;
}

/** Order of the link slots in a tech part. */
export const LINK_SERVICES: readonly LinkService[] = [
  'apple',
  'spotify',
  'yandex',
  'youtube',
  'bandcamp',
];

/** Statuses a review moves through. */
export const REVIEW_STATUSES: readonly ReviewStatus[] = [
  'draft',
  'scheduled',
  'published',
  'missed',
  'archive',
];

/** Whether a lookup is queued or running, so its result is still to come. */
export function isLookupActive(status: LookupStatus | undefined): boolean {
  return status === 'pending' || status === 'running';
}

/** Raised when a review does not exist. */
export class ReviewNotFoundError extends Error {
  override readonly name = 'ReviewNotFoundError';
  readonly reviewId: string;

  constructor(reviewId: string) {
    super(`Review ${reviewId} not found`);
    this.reviewId = reviewId;
  }
}

/** Raised when a lookup is requested while another one is queued or running. */
export class LookupInProgressError extends Error {
  override readonly name = 'LookupInProgressError';

  constructor() {
    super('A lookup is already running');
  }
}
