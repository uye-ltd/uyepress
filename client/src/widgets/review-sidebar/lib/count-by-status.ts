import type { ReviewStatus, ReviewSummary } from '@/entities/review';

/** Number of reviews in a status. */
export function countByStatus(reviews: readonly ReviewSummary[], status: ReviewStatus): number {
  return reviews.filter((review) => review.status === status).length;
}
