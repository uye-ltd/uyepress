import { queryOptions } from '@tanstack/react-query';

import type { AlbumRepository } from './repository';

const albumKeys = {
  all: ['albums'] as const,
  tracks: (url: string) => [...albumKeys.all, 'tracks', url] as const,
};

/** Query options for albums read through `repository`. */
export const albumQueries = {
  tracks: (repository: AlbumRepository, url: string) =>
    queryOptions({
      queryKey: albumKeys.tracks(url),
      queryFn: () => repository.tracks(url),
      // A released album does not change.
      staleTime: Number.POSITIVE_INFINITY,
    }),
};
