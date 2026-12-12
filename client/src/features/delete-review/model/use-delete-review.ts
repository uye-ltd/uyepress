import { useMutation, useQueryClient } from '@tanstack/react-query';

import { reviewKeys, ReviewNotFoundError, useReviewRepository } from '@/entities/review';

/**
 * Deletes a review and refreshes review queries; a review that is already gone counts as deleted.
 * `onRemoved` runs as soon as the server has deleted it, before the queries are forgotten.
 */
export function useDeleteReview(onRemoved?: (id: string) => void) {
  const repository = useReviewRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await repository.remove(id);
      } catch (error) {
        if (!(error instanceof ReviewNotFoundError)) {
          throw error;
        }
      }
      onRemoved?.(id);
    },
    onSuccess: (_result, id) => {
      queryClient.removeQueries({ queryKey: reviewKeys.detail(id) });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: reviewKeys.lists() }),
  });
}
