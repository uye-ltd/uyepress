import { useMutation, useQueryClient } from '@tanstack/react-query';

import { LookupInProgressError, reviewKeys, useReviewRepository } from '@/entities/review';

/** Queues the lookup of a review again; a lookup that is already queued counts as success. */
export function useRefreshLookup(reviewId: string) {
  const repository = useReviewRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        return await repository.lookup(reviewId);
      } catch (error) {
        if (error instanceof LookupInProgressError) {
          return undefined;
        }
        throw error;
      }
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: reviewKeys.detail(reviewId) }),
        queryClient.invalidateQueries({ queryKey: reviewKeys.lists() }),
      ]),
  });
}
