import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { coverKeys } from '@/entities/cover';
import { dossierKeys } from '@/entities/dossier';
import { isLookupActive, reviewKeys } from '@/entities/review';
import type { LookupStatus } from '@/entities/review';

/** Refreshes the dossier, covers, tag suggestions, and lists when a review's lookup finishes. */
export function useLookupSync(reviewId: string, status: LookupStatus): void {
  const queryClient = useQueryClient();
  const previous = useRef<{ id: string; status: LookupStatus }>({ id: reviewId, status });

  useEffect(() => {
    const before = previous.current;
    previous.current = { id: reviewId, status };
    if (before.id !== reviewId || !isLookupActive(before.status) || isLookupActive(status)) {
      return;
    }
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: dossierKeys.detail(reviewId) }),
      queryClient.invalidateQueries({ queryKey: coverKeys.list(reviewId) }),
      queryClient.invalidateQueries({ queryKey: reviewKeys.tagSuggestions(reviewId) }),
      queryClient.invalidateQueries({ queryKey: reviewKeys.lists() }),
    ]);
  }, [queryClient, reviewId, status]);
}
