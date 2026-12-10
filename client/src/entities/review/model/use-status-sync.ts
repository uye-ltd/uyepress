import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { reviewKeys } from './queries';
import type { ReviewStatus } from './review';

/** Refreshes the lists when an open review leaves `scheduled` for `published` or `missed`. */
export function useStatusSync(reviewId: string, status: ReviewStatus): void {
  const queryClient = useQueryClient();
  const previous = useRef<{ id: string; status: ReviewStatus }>({ id: reviewId, status });

  useEffect(() => {
    const before = previous.current;
    previous.current = { id: reviewId, status };
    if (
      before.id === reviewId &&
      before.status === 'scheduled' &&
      (status === 'published' || status === 'missed')
    ) {
      void queryClient.invalidateQueries({ queryKey: reviewKeys.lists() });
    }
  }, [queryClient, reviewId, status]);
}
