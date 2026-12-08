import type { Cover as CoverDto, CoverOrigin } from '@/shared/api';

export type { CoverOrigin };

/** A cover candidate of a review; image URLs are ready to use in `src`. */
export type Cover = Readonly<CoverDto>;

/** Raised when the review of a cover request does not exist. */
export class CoverReviewNotFoundError extends Error {
  override readonly name = 'CoverReviewNotFoundError';
  readonly reviewId: string;

  constructor(reviewId: string) {
    super(`Review ${reviewId} not found`);
    this.reviewId = reviewId;
  }
}
