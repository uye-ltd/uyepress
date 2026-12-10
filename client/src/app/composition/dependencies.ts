import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import { createHttpChannelRepository } from '@/entities/channel';
import type { ChannelRepository } from '@/entities/channel';
import { createHttpCoverRepository } from '@/entities/cover';
import type { CoverRepository } from '@/entities/cover';
import { createHttpDossierRepository } from '@/entities/dossier';
import type { DossierRepository } from '@/entities/dossier';
import { createBandcampAdapter, createHttpAlbumRepository } from '@/entities/playback';
import type { AlbumRepository, PlaybackAdapter } from '@/entities/playback';
import { createHttpReviewRepository } from '@/entities/review';
import type { ReviewRepository } from '@/entities/review';
import { createApiClient, isTransientError } from '@/shared/api';
import type { ApiClient } from '@/shared/api';
import type { AppConfig } from '@/shared/config';
import type { Logger } from '@/shared/lib/logger';

/** Everything the component tree needs from the outside world. */
export interface AppDependencies {
  readonly logger: Logger;
  readonly queryClient: QueryClient;
  readonly apiClient: ApiClient;
  readonly reviewRepository: ReviewRepository;
  readonly dossierRepository: DossierRepository;
  readonly coverRepository: CoverRepository;
  readonly channelRepository: ChannelRepository;
  readonly albumRepository: AlbumRepository;
  /** Services that can play albums in this browser. */
  readonly playbackAdapters: readonly PlaybackAdapter[];
}

/** Creates a query client that logs failed queries and mutations. */
export function createQueryClient(logger: Logger): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        logger.error('Query failed', { error, queryKey: query.queryKey });
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        logger.error('Mutation failed', { error, mutationKey: mutation.options.mutationKey });
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Client errors, missing entities, and invalid responses fail the same way on every attempt.
        retry: (failureCount, error) => failureCount < 1 && isTransientError(error),
      },
    },
  });
}

/** Composition root: binds ports to adapters for the running application. */
export function createDependencies(config: AppConfig, logger: Logger): AppDependencies {
  const apiClient = createApiClient({ baseUrl: config.apiBaseUrl });
  const albumRepository = createHttpAlbumRepository(apiClient);
  return {
    logger,
    queryClient: createQueryClient(logger),
    apiClient,
    reviewRepository: createHttpReviewRepository(apiClient),
    dossierRepository: createHttpDossierRepository(apiClient),
    coverRepository: createHttpCoverRepository(apiClient),
    channelRepository: createHttpChannelRepository(apiClient),
    albumRepository,
    playbackAdapters: [createBandcampAdapter(albumRepository)],
  };
}
