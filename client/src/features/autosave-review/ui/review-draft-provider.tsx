import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useReviewRepository } from '@/entities/review';

import { createDraftSaver } from '../model/draft-saver';
import { hasUnsavedDrafts } from '../model/draft-store';
import { forgetKeptDrafts } from '../model/kept-drafts';
import { DraftSaverProvider } from '../model/saver-context';

/**
 * Provides the background saver of review drafts. It first saves the edits that wait since an
 * ended session. Pending changes are sent when the page is
 * hidden or closed (as `keepalive` requests) and when the provider unmounts. Closing the page with
 * unsaved changes asks for confirmation.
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
    const stop = saver.start();
    // Edits that an ended session left unsaved.
    forgetKeptDrafts();
    void saver.flushAll();
    const flushOnExit = (): void => {
      void saver.flushAll({ keepalive: true });
    };
    const warnBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (hasUnsavedDrafts()) {
        event.preventDefault();
      }
      flushOnExit();
    };
    const flushWhenHidden = (): void => {
      if (document.visibilityState === 'hidden') {
        flushOnExit();
      }
    };
    window.addEventListener('online', saver.retryFailed);
    window.addEventListener('pagehide', flushOnExit);
    window.addEventListener('beforeunload', warnBeforeUnload);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      stop();
      window.removeEventListener('online', saver.retryFailed);
      window.removeEventListener('pagehide', flushOnExit);
      window.removeEventListener('beforeunload', warnBeforeUnload);
      document.removeEventListener('visibilitychange', flushWhenHidden);
      void saver.flushAll();
    };
  }, [saver]);

  return <DraftSaverProvider value={saver}>{children}</DraftSaverProvider>;
}
