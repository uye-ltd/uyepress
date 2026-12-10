import { queryOptions } from '@tanstack/react-query';

import type { AlbumService } from './album';
import type { AlbumRepository } from './repository';
import type { PlaybackSignIn } from './sign-in';

const albumKeys = {
  all: ['albums'] as const,
  tracks: (url: string) => [...albumKeys.all, 'tracks', url] as const,
  signInObstacle: (service: AlbumService) => [...albumKeys.all, 'sign-in', service] as const,
};

/** Query options for albums read through `repository`. */
export const albumQueries = {
  tracks: (repository: AlbumRepository, url: string) =>
    queryOptions({
      queryKey: albumKeys.tracks(url),
      queryFn: () => repository.tracks(url),
      // A released album rarely changes; the player refreshes it on request.
      staleTime: Number.POSITIVE_INFINITY,
    }),
  /** Why the user cannot sign in to `service`, or null. */
  signInObstacle: (service: AlbumService, signIn: PlaybackSignIn) =>
    queryOptions({
      queryKey: albumKeys.signInObstacle(service),
      queryFn: signIn.obstacle,
      staleTime: Number.POSITIVE_INFINITY,
    }),
};
