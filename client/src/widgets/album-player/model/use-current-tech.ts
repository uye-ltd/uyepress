import { useQuery } from '@tanstack/react-query';

import { reviewQueries, useReviewRepository } from '@/entities/review';
import type { TechPart } from '@/entities/review';
import { useDraftTech } from '@/features/autosave-review';

/** Tech part of a review as it is being edited; undefined until the review loads. */
export function useCurrentTech(reviewId: string): TechPart | undefined {
  const review = useQuery(reviewQueries.detail(useReviewRepository(), reviewId));
  return useDraftTech(reviewId) ?? review.data?.tech;
}
