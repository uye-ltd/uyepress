import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useDebouncedValue } from '@/shared/lib/react';

import type { PostDraft } from './publication';
import { reviewQueries } from './queries';
import { useReviewRepository } from './repository-context';

/** Wait after the last edit before the post is rendered again. */
const RENDER_DELAY_MS = 250;

/**
 * Renders `draft` on the server once it stops changing for `delayMs`; the last post stays in
 * `data` while the next one renders. Callers with equal drafts share one request.
 */
export function useRenderedPost(draft: PostDraft, delayMs = RENDER_DELAY_MS, enabled = true) {
  const repository = useReviewRepository();
  // A string key keeps the debounce from restarting when an equal draft is a new object.
  const key = useDebouncedValue(JSON.stringify(draft), delayMs);
  const debounced = useMemo(() => JSON.parse(key) as PostDraft, [key]);
  const query = useQuery({ ...reviewQueries.render(repository, debounced), enabled });
  return {
    post: query.data,
    error: query.error,
    /** Whether the shown post is older than the draft. */
    stale: key !== JSON.stringify(draft) || query.isPlaceholderData || query.isFetching,
    isPending: query.isPending,
    /** Renders the draft again after a failure. */
    retry: () => {
      void query.refetch();
    },
  };
}
