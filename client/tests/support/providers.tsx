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
import { AlbumRepositoryProvider, PlaybackAdaptersProvider } from '@/entities/playback';
import type { AlbumRepository, PlaybackAdapter } from '@/entities/playback';
import { PublishedReviewRepositoryProvider } from '@/entities/published-review';
import type { PublishedReviewRepository } from '@/entities/published-review';
import { ReviewRepositoryProvider } from '@/entities/review';
import type { ReviewRepository } from '@/entities/review';
import { SessionRepositoryProvider } from '@/entities/session';
import type { SessionRepository } from '@/entities/session';
import { ReviewDraftProvider } from '@/features/autosave-review';
import { ToastProvider, TooltipProvider } from '@/shared/ui';

import { createFakeAlbumRepository } from './album';
import { createFakeChannelRepository } from './channel';
import { createFakeCoverRepository } from './cover';
import { createFakeDossierRepository } from './dossier';
import { createFakePublishedReviewRepository } from './published-review';
import { createQueryWrapper, createTestQueryClient } from './query-client';
import { createFakeReviewRepository } from './review';
import { createFakeSessionRepository } from './session';

export interface TestDependencies {
  readonly queryClient?: QueryClient;
  readonly reviewRepository?: ReviewRepository;
  readonly dossierRepository?: DossierRepository;
  readonly coverRepository?: CoverRepository;
  readonly channelRepository?: ChannelRepository;
  readonly albumRepository?: AlbumRepository;
  readonly playbackAdapters?: readonly PlaybackAdapter[];
  readonly sessionRepository?: SessionRepository;
  readonly publishedReviewRepository?: PublishedReviewRepository;
  /** Autosave debounce; short by default. */
  readonly delayMs?: number;
}

function createDefaults(): Required<TestDependencies> {
  return {
    queryClient: createTestQueryClient(),
    reviewRepository: createFakeReviewRepository(),
    dossierRepository: createFakeDossierRepository(),
    coverRepository: createFakeCoverRepository(),
    channelRepository: createFakeChannelRepository(),
    albumRepository: createFakeAlbumRepository(),
    playbackAdapters: [],
    sessionRepository: createFakeSessionRepository(),
    publishedReviewRepository: createFakePublishedReviewRepository(),
    delayMs: 20,
  };
}

/** Renders `ui` (and rerenders) with the query client, repositories, toasts, tooltips, and the draft saver. */
export function renderWithProviders(
  ui: ReactNode,
  overrides: TestDependencies = {},
): RenderResult & { queryClient: QueryClient } {
  const dependencies = { ...createDefaults(), ...overrides };
  const { queryClient } = dependencies;
  const QueryWrapper = createQueryWrapper(queryClient);
  const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
    <QueryWrapper>
      <ReviewRepositoryProvider value={dependencies.reviewRepository}>
        <DossierRepositoryProvider value={dependencies.dossierRepository}>
          <CoverRepositoryProvider value={dependencies.coverRepository}>
            <ChannelRepositoryProvider value={dependencies.channelRepository}>
              <AlbumRepositoryProvider value={dependencies.albumRepository}>
                <PlaybackAdaptersProvider value={dependencies.playbackAdapters}>
                  <SessionRepositoryProvider value={dependencies.sessionRepository}>
                    <PublishedReviewRepositoryProvider
                      value={dependencies.publishedReviewRepository}
                    >
                      <TooltipProvider>
                        <ToastProvider>
                          <ReviewDraftProvider delayMs={dependencies.delayMs}>
                            {children}
                          </ReviewDraftProvider>
                        </ToastProvider>
                      </TooltipProvider>
                    </PublishedReviewRepositoryProvider>
                  </SessionRepositoryProvider>
                </PlaybackAdaptersProvider>
              </AlbumRepositoryProvider>
            </ChannelRepositoryProvider>
          </CoverRepositoryProvider>
        </DossierRepositoryProvider>
      </ReviewRepositoryProvider>
    </QueryWrapper>
  );
  const view: RenderResult = render(ui, { wrapper });
  return { ...view, queryClient };
}
