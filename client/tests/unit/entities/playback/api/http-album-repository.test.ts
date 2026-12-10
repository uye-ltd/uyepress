import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { createHttpAlbumRepository } from '@/entities/playback';
import { createApiClient, getProblemType } from '@/shared/api';
import { createHandlers } from '@/shared/mocks';
import { server } from '@tests/support';
import {
  BANDCAMP_URL,
  createFakeAlbumRepository,
  describeAlbumRepositoryContract,
} from '@tests/support/album';

const create = () => {
  server.use(...createHandlers());
  return createHttpAlbumRepository(createApiClient({ baseUrl: '' }));
};

describeAlbumRepositoryContract('The fake', () => createFakeAlbumRepository());
describeAlbumRepositoryContract('The HTTP adapter', create);

describe('createHttpAlbumRepository', () => {
  it('sends refresh only when asked', async () => {
    const queries: string[] = [];
    const record = (request: Request): string => {
      queries.push(new URL(request.url).searchParams.get('refresh') ?? 'missing');
      return 'ok';
    };
    const repository = create();
    server.use(
      http.get('/api/v1/albums/tracks', ({ request }) => {
        record(request);
        return HttpResponse.json({ service: 'bandcamp', url: BANDCAMP_URL, uri: null, tracks: [] });
      }),
      http.get('/api/v1/albums/tracks/:id/stream', ({ request }) => {
        record(request);
        return HttpResponse.json({ url: 'https://t4.bcbits.com/x' });
      }),
    );

    await repository.tracks(BANDCAMP_URL);
    await repository.tracks(BANDCAMP_URL, { refresh: true });
    await repository.streamUrl(BANDCAMP_URL, '1');
    await repository.streamUrl(BANDCAMP_URL, '1', { refresh: true });

    expect(queries).toEqual(['false', 'true', 'false', 'true']);
  });

  it('keeps the problem type of a failure', async () => {
    const error: unknown = await create()
      .streamUrl(BANDCAMP_URL, '3')
      .catch((reason: unknown) => reason);

    expect(getProblemType(error)).toBe('track-not-playable');
  });
});
