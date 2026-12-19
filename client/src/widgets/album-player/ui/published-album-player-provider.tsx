import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import {
  AlbumRepositoryProvider,
  createBandcampAdapter,
  PlaybackAdaptersProvider,
  useAlbumRepository,
  usePlaybackAdapters,
} from '@/entities/playback';
import {
  publishedReviewKeys,
  publishedReviewQueries,
  usePublishedReviewRepository,
} from '@/entities/published-review';
import type { PublishedReview } from '@/entities/published-review';

import { AlbumPlayerContextProvider } from '../model/player-context';
import { createPublishedAlbumRepository, publishedAlbumLinks } from '../model/published-albums';
import { useAlbumPlayerValue } from '../model/use-album-player';

const ready = (): Promise<boolean> => Promise.resolve(true);

/** Repository and services that play a published review: Bandcamp streams come through the public routes. */
function usePublishedPlayback(slug: string) {
  const reviews = usePublishedReviewRepository();
  const albums = useAlbumRepository();
  const adapters = usePlaybackAdapters();
  const queryClient = useQueryClient();
  const [playback] = useState(() => {
    const repository = createPublishedAlbumRepository(
      reviews,
      // Albums are asked for only once the review has loaded.
      () => queryClient.getQueryData<PublishedReview>(publishedReviewKeys.detail(slug)),
      () => albums.spotifyClientId(),
    );
    const bandcamp = createBandcampAdapter(repository);
    return {
      albums: repository,
      adapters: adapters.map((adapter) => (adapter.service === 'bandcamp' ? bandcamp : adapter)),
      bandcamp,
    };
  });
  useEffect(
    () => () => {
      playback.bandcamp.release();
    },
    [playback],
  );
  return playback;
}

function PublishedPlayer({
  slug,
  review,
  children,
}: {
  readonly slug: string;
  readonly review: PublishedReview | undefined;
  readonly children: ReactNode;
}): ReactNode {
  const value = useAlbumPlayerValue({
    ownerId: slug,
    links: review === undefined ? null : publishedAlbumLinks(review),
    compilation: review?.artist.trim().toUpperCase() === 'VA',
    refreshable: false,
    beforeSignIn: ready,
  });
  return <AlbumPlayerContextProvider value={value}>{children}</AlbumPlayerContextProvider>;
}

/**
 * Keeps the player of a published review for readers, with the album repository of its public
 * routes; mount one per review (`key={slug}`).
 */
export function PublishedAlbumPlayerProvider({
  slug,
  children,
}: {
  readonly slug: string;
  readonly children: ReactNode;
}): ReactNode {
  const review = useQuery(publishedReviewQueries.detail(usePublishedReviewRepository(), slug));
  const { albums, adapters } = usePublishedPlayback(slug);
  return (
    <AlbumRepositoryProvider value={albums}>
      <PlaybackAdaptersProvider value={adapters}>
        <PublishedPlayer slug={slug} review={review.data}>
          {children}
        </PublishedPlayer>
      </PlaybackAdaptersProvider>
    </AlbumRepositoryProvider>
  );
}
