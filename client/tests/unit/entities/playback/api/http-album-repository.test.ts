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
  it('keeps the problem type of a failure', async () => {
    const error: unknown = await create()
      .streamUrl(BANDCAMP_URL, '3')
      .catch((reason: unknown) => reason);

    expect(getProblemType(error)).toBe('track-not-playable');
  });
});
