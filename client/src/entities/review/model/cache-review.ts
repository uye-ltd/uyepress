import type { QueryClient } from '@tanstack/react-query';

import { cacheListRow } from './cache-list-row';
import { reviewKeys } from './queries';
import type { Review } from './review';
import { toReviewSummary } from './review-summary';

/**
 * Stores a review the server just returned from a write and updates its row in the lists. A read
 * that started earlier is cancelled first, so it cannot resolve later and overwrite the write.
 */
export async function cacheReview(queryClient: QueryClient, review: Review): Promise<void> {
  const queryKey = reviewKeys.detail(review.id);
  // Waits for the cancelled read to settle: it reverts its query state when it ends.
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, review);
  // Waits for cancelled list reads only: publishing waits for a save, which must not wait for more.
  await cacheListRow(queryClient, toReviewSummary(review));
}
