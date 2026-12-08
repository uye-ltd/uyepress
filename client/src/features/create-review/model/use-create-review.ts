import { useMutation, useQueryClient } from '@tanstack/react-query';

import { reviewKeys, useReviewRepository } from '@/entities/review';

/** Creates a review, which queues its lookup, and refreshes review lists. */
export function useCreateReview() {
  const repository = useReviewRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { artist: string; album: string }) => repository.create(input),
    onSuccess: async (review) => {
      queryClient.setQueryData(reviewKeys.detail(review.id), review);
      await queryClient.invalidateQueries({ queryKey: reviewKeys.lists() });
    },
  });
}
