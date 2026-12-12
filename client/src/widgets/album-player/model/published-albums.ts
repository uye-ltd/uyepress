import type { AlbumRepository } from '@/entities/playback';
import type { PublishedReview, PublishedReviewRepository } from '@/entities/published-review';

import type { AlbumLinks } from './album-links';

/** Album links of a published review by service. */
export function publishedAlbumLinks(review: PublishedReview): AlbumLinks {
  return Object.fromEntries(review.albums.map((album) => [album.service, album.url]));
}

/**
 * Album repository of one published review: its albums through the public routes, which know them
 * by the review's slug and the service instead of the URL.
 */
export function createPublishedAlbumRepository(
  reviews: PublishedReviewRepository,
  review: () => PublishedReview | undefined,
  spotifyClientId: () => Promise<string | null>,
): AlbumRepository {
  const find = (url: string) => {
    const current = review();
    const album = current?.albums.find((candidate) => candidate.url === url);
    if (current === undefined || album === undefined) {
      throw new Error(`The review has no album at ${url}`);
    }
    return { slug: current.slug, service: album.service };
  };
  return {
    tracks: async (url) => {
      const { slug, service } = find(url);
      return { ...(await reviews.tracks(slug, service)), url };
    },
    streamUrl: async (albumUrl, trackId) => {
      const { slug, service } = find(albumUrl);
      return reviews.streamUrl(slug, service, trackId);
    },
    spotifyClientId,
  };
}
