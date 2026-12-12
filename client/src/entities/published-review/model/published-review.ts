import type {
  AlbumSource,
  AlbumTracks,
  PublicFacets,
  PublicReview,
  PublicReviewCard,
  PublicReviewPage,
  RelatedGroup as RelatedGroupDto,
  RelatedKind,
} from '@/shared/api';

export type { AlbumSource, AlbumTracks, RelatedKind };

/** A published review in a list: the record, its cover, tags, and where it was posted. */
export type PublishedReviewCard = Readonly<PublicReviewCard>;

/** A published review with its text, links, and playable albums. */
export type PublishedReview = Readonly<PublicReview>;

/** Counts of the list filters: tags, decades, and years. */
export type ReviewFacets = Readonly<PublicFacets>;

/** One page of the public list. */
export type PublishedReviewPage = Readonly<PublicReviewPage>;

/** Other published reviews of the same artist, the same label, or with shared tags. */
export type RelatedGroup = Readonly<RelatedGroupDto>;

/** Orders of the public list. */
export type ReviewSort = 'newest' | 'year' | 'az';

/** Orders of the public list, as offered to readers. */
export const REVIEW_SORTS: readonly ReviewSort[] = ['newest', 'year', 'az'];

/** Filters and order of the public list; omitted fields do not filter. */
export interface ReviewFilter {
  readonly q?: string | undefined;
  /** Hashtags without `#`; a review must carry all of them. */
  readonly tags?: readonly string[] | undefined;
  /** A decade such as 1990. */
  readonly decade?: number | undefined;
  readonly year?: number | undefined;
  readonly sort?: ReviewSort | undefined;
}

/** Raised when no published review has a slug or ID. */
export class PublishedReviewNotFoundError extends Error {
  override readonly name = 'PublishedReviewNotFoundError';
  readonly slug: string;

  constructor(slug: string) {
    super(`Review ${slug} not found`);
    this.slug = slug;
  }
}
