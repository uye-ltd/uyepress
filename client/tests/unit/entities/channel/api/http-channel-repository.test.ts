import { beforeEach, describe, expect, it } from 'vitest';

import { TelegramNotConfiguredError } from '@/entities/channel';
import { createHttpChannelRepository } from '@/entities/channel/api/http-channel-repository';
import { createApiClient } from '@/shared/api';
import { createHandlers, createPublishingDb, createReviewsDb } from '@/shared/mocks';
import { server } from '@tests/support';
import {
  createFakeChannelRepository,
  describeChannelRepositoryContract,
} from '@tests/support/channel';

const reviews = createReviewsDb();
const publishing = createPublishingDb(reviews);

beforeEach(() => {
  publishing.reset();
  server.use(...createHandlers(reviews, '', publishing));
});

const createRepository = () => createHttpChannelRepository(createApiClient({ baseUrl: '' }));

describeChannelRepositoryContract('HTTP repository with mock handlers', createRepository);
describeChannelRepositoryContract('In-memory fake', () => createFakeChannelRepository());

describe('createHttpChannelRepository', () => {
  it('reports the rights problems of a channel', async () => {
    const repository = createRepository();
    const { id } = await repository.create({
      title: 'Main',
      chat_id: '@noadmin_chat',
      is_test: false,
    });

    await expect(repository.check(id)).resolves.toMatchObject({
      ok: false,
      problems: [{ code: 'cannot_post' }],
    });
  });

  it('throws TelegramNotConfiguredError without a bot token', async () => {
    const off = createPublishingDb(reviews, {
      telegramConfigured: false,
      channels: [{ title: 'Main', chat_id: '@uyepress' }],
    });
    server.use(...createHandlers(reviews, '', off));

    await expect(createRepository().check(off.channels()[0]?.id ?? '')).rejects.toThrow(
      TelegramNotConfiguredError,
    );
  });
});
