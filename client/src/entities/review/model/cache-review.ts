import type { QueryClient } from '@tanstack/react-query';

import { reviewKeys } from './queries';
import type { Review } from './review';

/**
 * Stores a review the server just returned from a write and refreshes the lists. A read of the
 * review that started earlier is cancelled first, so it cannot resolve later and overwrite it.
 */
export async function cacheReview(queryClient: QueryClient, review: Review): Promise<void> {
  const queryKey = reviewKeys.detail(review.id);
  // Waits for the cancelled read to settle: it reverts its query state when it ends.
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, review);
  // Not awaited: publishing waits for a save, which must not wait for the lists.
  void queryClient.invalidateQueries({ queryKey: reviewKeys.lists() });
}
