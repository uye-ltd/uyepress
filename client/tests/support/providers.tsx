import type { QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import type { ReactNode } from 'react';

import { ChannelRepositoryProvider } from '@/entities/channel';
import type { ChannelRepository } from '@/entities/channel';
import { CoverRepositoryProvider } from '@/entities/cover';
import type { CoverRepository } from '@/entities/cover';
import { DossierRepositoryProvider } from '@/entities/dossier';
import type { DossierRepository } from '@/entities/dossier';
import { ReviewRepositoryProvider } from '@/entities/review';
import type { ReviewRepository } from '@/entities/review';
import { ReviewDraftProvider } from '@/features/autosave-review';
import { ToastProvider, TooltipProvider } from '@/shared/ui';

import { createFakeChannelRepository } from './channel';
import { createFakeCoverRepository } from './cover';
import { createFakeDossierRepository } from './dossier';
import { createQueryWrapper, createTestQueryClient } from './query-client';
import { createFakeReviewRepository } from './review';

export interface TestDependencies {
  readonly queryClient?: QueryClient;
  readonly reviewRepository?: ReviewRepository;
  readonly dossierRepository?: DossierRepository;
  readonly coverRepository?: CoverRepository;
  readonly channelRepository?: ChannelRepository;
  /** Autosave debounce; short by default. */
  readonly delayMs?: number;
}

/** Renders `ui` (and rerenders) with the query client, repositories, toasts, tooltips, and the draft saver. */
export function renderWithProviders(
  ui: ReactNode,
  {
    queryClient = createTestQueryClient(),
    reviewRepository = createFakeReviewRepository(),
    dossierRepository = createFakeDossierRepository(),
    coverRepository = createFakeCoverRepository(),
    channelRepository = createFakeChannelRepository(),
    delayMs = 20,
  }: TestDependencies = {},
): RenderResult & { queryClient: QueryClient } {
  const QueryWrapper = createQueryWrapper(queryClient);
  const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
    <QueryWrapper>
      <ReviewRepositoryProvider value={reviewRepository}>
        <DossierRepositoryProvider value={dossierRepository}>
          <CoverRepositoryProvider value={coverRepository}>
            <ChannelRepositoryProvider value={channelRepository}>
              <TooltipProvider>
                <ToastProvider>
                  <ReviewDraftProvider delayMs={delayMs}>{children}</ReviewDraftProvider>
                </ToastProvider>
              </TooltipProvider>
            </ChannelRepositoryProvider>
          </CoverRepositoryProvider>
        </DossierRepositoryProvider>
      </ReviewRepositoryProvider>
    </QueryWrapper>
  );
  const view: RenderResult = render(ui, { wrapper });
  return { ...view, queryClient };
}
