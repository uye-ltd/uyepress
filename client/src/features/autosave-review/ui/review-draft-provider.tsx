import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useReviewRepository } from '@/entities/review';

import { createDraftSaver } from '../model/draft-saver';
import { DraftSaverProvider } from '../model/saver-context';

/**
 * Provides the background saver of review drafts. Pending changes are sent when the page is
 * hidden or closed (as `keepalive` requests) and when the provider unmounts.
 */
export function ReviewDraftProvider({
  children,
  delayMs,
}: {
  readonly children: ReactNode;
  /** Debounce of the saves; tests shorten it. */
  readonly delayMs?: number;
}): ReactNode {
  const repository = useReviewRepository();
  const queryClient = useQueryClient();
  const [saver] = useState(() =>
    createDraftSaver({ repository, queryClient, ...(delayMs === undefined ? {} : { delayMs }) }),
  );

  useEffect(() => {
    const flushOnExit = (): void => {
      void saver.flushAll({ keepalive: true });
    };
    const flushWhenHidden = (): void => {
      if (document.visibilityState === 'hidden') {
        flushOnExit();
      }
    };
    window.addEventListener('pagehide', flushOnExit);
    window.addEventListener('beforeunload', flushOnExit);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      window.removeEventListener('pagehide', flushOnExit);
      window.removeEventListener('beforeunload', flushOnExit);
      document.removeEventListener('visibilitychange', flushWhenHidden);
      void saver.flushAll();
    };
  }, [saver]);

  return <DraftSaverProvider value={saver}>{children}</DraftSaverProvider>;
}
