import { describe, expect, it } from 'vitest';

import type { Album, AlbumRepository, AlbumService } from '@/entities/playback';
import { findAlbum } from '@/shared/mocks/albums';

export const SPOTIFY_URL = 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy';
export const BANDCAMP_URL = 'https://danielcrommie.bandcamp.com/album/animosity';

/** Album with tracks "One" to "Four"; "Two" cannot be played. */
export function makeAlbum(
  service: AlbumService = 'bandcamp',
  overrides: Partial<Album> = {},
): Album {
  return {
    service,
    url: service === 'spotify' ? SPOTIFY_URL : BANDCAMP_URL,
    uri: null,
    tracks: ['One', 'Two', 'Three', 'Four'].map((title, index) => ({
      id: `${service}-${String(index + 1)}`,
      position: index + 1,
      title,
      duration_seconds: 100 + index,
      playable: title !== 'Two',
      uri: null,
      artist: null,
    })),
    ...overrides,
  };
}

/** In-memory `AlbumRepository`: the mock album behind every URL, or `albums` when given. */
export function createFakeAlbumRepository(albums?: readonly Album[]): AlbumRepository {
  const find = (url: string): Promise<Album> => {
    const album =
      albums === undefined ? findAlbum(url) : albums.find((candidate) => candidate.url === url);
    return album === undefined
      ? Promise.reject(new Error(`No album at ${url}`))
      : Promise.resolve(album);
  };
  return {
    tracks: (url) => find(url),
    streamUrl: async (albumUrl, trackId) => {
      const { tracks } = await find(albumUrl);
      if (!tracks.some((track) => track.id === trackId && track.playable)) {
        throw new Error(`No stream of ${trackId}`);
      }
      return `https://t4.bcbits.com/stream/${trackId}`;
    },
    spotifyClientId: () => Promise.resolve('mock-spotify-client'),
  };
}

/** Behavior every `AlbumRepository` shares; `create` must serve the mock albums. */
export function describeAlbumRepositoryContract(name: string, create: () => AlbumRepository): void {
  describe(`${name} satisfies the AlbumRepository contract`, () => {
    it('lists the tracks under the URL it was asked for', async () => {
      const album = await create().tracks(SPOTIFY_URL);

      expect(album).toMatchObject({ service: 'spotify', url: SPOTIFY_URL });
      expect(album.tracks[0]).toMatchObject({ id: '1', position: 1, playable: true });
    });

    it('accepts the refresh option', async () => {
      const album = await create().tracks(SPOTIFY_URL, { refresh: true });

      expect(album).toMatchObject({ service: 'spotify', url: SPOTIFY_URL });
      await expect(create().streamUrl(BANDCAMP_URL, '1', { refresh: true })).resolves.toMatch(
        /^(https|data):/,
      );
    });

    it('rejects a URL that is not an album', async () => {
      await expect(create().tracks('https://example.com/album/x')).rejects.toThrow();
    });

    it('knows the Spotify client ID', async () => {
      await expect(create().spotifyClientId()).resolves.toBe('mock-spotify-client');
    });

    it('resolves the stream of a playable track only', async () => {
      const repository = create();

      await expect(repository.streamUrl(BANDCAMP_URL, '1')).resolves.toMatch(/^(https|data):/);
      await expect(repository.streamUrl(BANDCAMP_URL, '3')).rejects.toThrow();
    });
  });
}
