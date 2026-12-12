import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { NewReview } from '@/entities/review';
import { cacheReview, useReviewRepository } from '@/entities/review';

/** Creates a review, which queues its lookup, and refreshes review lists. */
export function useCreateReview() {
  const repository = useReviewRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewReview) => repository.create(input),
    onSuccess: (review) => cacheReview(queryClient, review),
  });
}
