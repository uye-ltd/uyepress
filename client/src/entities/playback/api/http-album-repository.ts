import { albumsSpotifyClient, albumsStream, albumsTracks } from '@/shared/api';
import type { ApiClient } from '@/shared/api';

import type { AlbumRepository } from '../model/repository';

/** Album repository backed by `/api/v1/albums`. */
export function createHttpAlbumRepository(client: ApiClient): AlbumRepository {
  return {
    tracks: async (url) => {
      const { data } = await albumsTracks({ client, query: { url }, throwOnError: true });
      return { ...data, url };
    },
    streamUrl: async (albumUrl, trackId) => {
      const { data } = await albumsStream({
        client,
        path: { track_id: trackId },
        query: { url: albumUrl },
        throwOnError: true,
      });
      return data.url;
    },
    spotifyClientId: async () => {
      const { data } = await albumsSpotifyClient({ client, throwOnError: true });
      return data.client_id;
    },
  };
}
