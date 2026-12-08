import { useMutation, useQueryClient } from '@tanstack/react-query';

import { reviewKeys, useReviewRepository } from '@/entities/review';

/** Selects the cover of a review. */
export function useSelectCover(reviewId: string) {
  const repository = useReviewRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (coverId: string | null) => repository.update(reviewId, { cover_id: coverId }),
    onSuccess: async (review) => {
      queryClient.setQueryData(reviewKeys.detail(reviewId), review);
      await queryClient.invalidateQueries({ queryKey: reviewKeys.lists() });
    },
  });
}
