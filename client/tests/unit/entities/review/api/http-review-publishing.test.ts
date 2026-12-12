import { describe, expect, it } from 'vitest';

import { PublishError } from '@/entities/review';
import { createHttpReviewRepository } from '@/entities/review/api/http-review-repository';
import { createApiClient } from '@/shared/api';
import { createHandlers, createPublishingDb, createReviewsDb } from '@/shared/mocks';
import { server } from '@tests/support';

const BODY = {
  type: 'doc' as const,
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cold and slow.' }] }],
};

interface SetupOptions {
  readonly telegramConfigured?: boolean;
  readonly chatId?: string;
  readonly body?: boolean;
}

const DEFAULTS = { telegramConfigured: true, chatId: '@uyepress', body: true };

async function setup(options: SetupOptions = {}) {
  const { telegramConfigured, chatId, body } = { ...DEFAULTS, ...options };
  const reviews = createReviewsDb({
    seed: [{ artist: 'Daniel Crommie', album: 'Animosity', done: true }],
  });
  const publishing = createPublishingDb(reviews, {
    telegramConfigured,
    channels: [{ title: 'Uye', chat_id: chatId }],
  });
  server.use(...createHandlers(reviews, '', publishing));
  const repository = createHttpReviewRepository(createApiClient({ baseUrl: '' }));
  const [summary] = reviews.list();
  const [channel] = publishing.channels();
  const id = String(summary?.id);
  const channelId = String(channel?.id);
  if (body) {
    await repository.update(id, { body: BODY });
  }
  return { repository, id, channelId };
}

async function failure(promise: Promise<unknown>): Promise<PublishError> {
  const error: unknown = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(PublishError);
  return error as PublishError;
}

describe('createHttpReviewRepository publishing', () => {
  it('publishes, updates the post, and refuses a second publish', async () => {
    const { repository, id, channelId } = await setup();

    const published = await repository.publish(id, { channelId, silent: true });
    expect(published).toMatchObject({
      status: 'published',
      publication: { channel_title: 'Uye', silent: true, message_url: 'https://t.me/uyepress/100' },
    });

    const updated = await repository.updatePost(id);
    expect(updated.publication?.edited_at).not.toBeNull();

    const error = await failure(repository.publish(id, { channelId, silent: false }));
    expect(error.reason).toBe('conflict');
  });

  it('schedules, unschedules, and sends tests', async () => {
    const { repository, id, channelId } = await setup();
    const at = new Date(Date.now() + 3_600_000).toISOString();

    await expect(repository.schedule(id, { channelId, silent: false, at })).resolves.toMatchObject({
      status: 'scheduled',
      publication: { scheduled_at: at },
    });
    await expect(repository.unschedule(id)).resolves.toMatchObject({
      status: 'draft',
      publication: null,
    });
    await expect(repository.testSend(id, channelId)).resolves.toMatchObject({
      kind: 'test',
      message_url: 'https://t.me/uyepress/100',
    });
  });

  it('renders the stored cover and refuses an unknown one', async () => {
    const { repository } = await setup({ body: false });
    const draft = {
      body: BODY,
      tech: {
        artist: 'A',
        title: 'B',
        year: null,
        label: null,
        tags: [],
        links: [],
      },
      post_mode: 'text' as const,
    };

    await expect(repository.render({ ...draft, cover_id: null })).resolves.toMatchObject({
      text: 'Cold and slow.\n\nA\nB',
      limit: 4096,
      problems: [{ code: 'no_cover' }],
    });
    await expect(repository.render({ ...draft, cover_id: 'missing' })).rejects.toThrow();
  });

  it('maps blocked posts to their problems', async () => {
    const { repository, id, channelId } = await setup({ body: false });
    const long = 'x'.repeat(1100);

    await repository.update(id, {
      body: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: long }] }],
      },
    });
    const error = await failure(repository.publish(id, { channelId, silent: false }));

    expect(error.reason).toBe('blocked');
    expect(error.problems.map((problem) => problem.code)).toEqual(['too_long']);
  });

  it('maps Telegram failures', async () => {
    const forbidden = await setup({ chatId: '@forbidden_chat' });
    expect(
      (await failure(forbidden.repository.publish(forbidden.id, { ...forbidden, silent: false })))
        .reason,
    ).toBe('channel_access');

    const flood = await setup({ chatId: '@flood_chat' });
    const limited = await failure(flood.repository.testSend(flood.id, flood.channelId));
    expect(limited).toMatchObject({ reason: 'rate_limited', retryAfter: 30 });

    const off = await setup({ telegramConfigured: false });
    expect((await failure(off.repository.updatePost(off.id))).reason).toBe('not_configured');
  });

  it('reports other failures with the server message', async () => {
    const { repository, id } = await setup();

    const error = await failure(repository.publish(id, { channelId: 'missing', silent: false }));

    expect(error).toMatchObject({ reason: 'other', message: 'Channel missing was not found' });
  });
});

describe('publishing validation', () => {
  it('rejects publishing actions on unavailable reviews or channels', async () => {
    const { repository, id, channelId } = await setup();
    const missing = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    const at = new Date(Date.now() + 3_600_000).toISOString();
    await expect(repository.publish(id, { channelId: missing, silent: false })).rejects.toThrow();
    await expect(
      repository.schedule(id, { channelId: missing, silent: false, at }),
    ).rejects.toThrow();
    await expect(repository.testSend(missing, channelId)).rejects.toThrow();
    await expect(repository.updatePost(id)).rejects.toThrow();
  });

  it('rejects a past time or missing offset and cannot schedule a published post', async () => {
    const { repository, id, channelId } = await setup();
    const input = { channelId, silent: false };
    await expect(
      repository.schedule(id, { ...input, at: '2020-01-01T12:00:00Z' }),
    ).rejects.toThrow();
    await expect(
      repository.schedule(id, { ...input, at: '2050-01-01T12:00:00' }),
    ).rejects.toThrow();
    await repository.publish(id, input);
    await expect(
      repository.schedule(id, { ...input, at: '2050-01-01T12:00:00Z' }),
    ).rejects.toThrow();
  });

  it('refuses schedule, test send and update without Telegram configured', async () => {
    const { repository, id, channelId } = await setup({ telegramConfigured: false });
    await expect(
      repository.schedule(id, { channelId, silent: false, at: '2050-01-01T12:00:00Z' }),
    ).rejects.toThrow();
    await expect(repository.testSend(id, channelId)).rejects.toThrow();
    await expect(repository.updatePost(id)).rejects.toThrow();
  });

  it('sends to a private Telegram channel and maps a rejected test send', async () => {
    const privateChannel = await setup({ chatId: '-1001234567890' });
    await expect(
      privateChannel.repository.testSend(privateChannel.id, privateChannel.channelId),
    ).resolves.toMatchObject({ message_url: 'https://t.me/c/1234567890/100' });
    const forbidden = await setup({ chatId: '@forbidden_chat' });
    await expect(
      forbidden.repository.testSend(forbidden.id, forbidden.channelId),
    ).rejects.toThrow();
  });
});

describe('publication prerequisites', () => {
  it('schedules and sends a test with the tech part alone', async () => {
    const { repository, id, channelId } = await setup({ body: false });
    await expect(
      repository.schedule(id, { channelId, silent: false, at: '2050-01-01T12:00:00Z' }),
    ).resolves.toMatchObject({ status: 'scheduled' });
    await expect(repository.testSend(id, channelId)).resolves.toMatchObject({ kind: 'test' });
  });

  it('reports flood control for test messages even for a chat with no public message link', async () => {
    const flood = await setup({ chatId: '@flood_test' });
    await expect(flood.repository.testSend(flood.id, flood.channelId)).rejects.toMatchObject({
      reason: 'rate_limited',
      retryAfter: 30,
    });
    const privateChat = await setup({ chatId: '1234567890' });
    await expect(
      privateChat.repository.testSend(privateChat.id, privateChat.channelId),
    ).resolves.toMatchObject({ message_url: null });
  });
});
