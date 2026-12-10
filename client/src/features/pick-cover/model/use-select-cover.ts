import { useMutation, useQueryClient } from '@tanstack/react-query';

import { cacheReview, useReviewRepository } from '@/entities/review';

/** Selects the cover of a review. */
export function useSelectCover(reviewId: string) {
  const repository = useReviewRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (coverId: string | null) => repository.update(reviewId, { cover_id: coverId }),
    onSuccess: (review) => cacheReview(queryClient, review),
  });
}
