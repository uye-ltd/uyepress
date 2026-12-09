import { afterEach, describe, expect, it, vi } from 'vitest';

import { PublishError } from '@/entities/review';
import type { RenderedPost } from '@/entities/review';
import { blockedReason } from '@/features/publish-review/model/blocked-reason';
import { pickChannels, rememberChannel } from '@/features/publish-review/model/last-channel';
import { describePublishError } from '@/features/publish-review/model/publish-error';
import {
  parseScheduleTime,
  suggestScheduleTime,
  toLocalInputValue,
} from '@/features/publish-review/model/schedule-time';
import { createFakeChannelRepository } from '@tests/support/channel';

const post: RenderedPost = {
  text: 'Dark ambient',
  entities: [],
  length: 12,
  limit: 1024,
  mode: 'caption',
  problems: [],
};

describe('publishing preferences', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('chooses a channel of the right kind, remembers a choice and honors a scheduled channel', async () => {
    const repository = createFakeChannelRepository();
    const test = await repository.create({ title: 'Test', chat_id: '@test_chat', is_test: true });
    const main = await repository.create({ title: 'Main', chat_id: '@main_chat', is_test: false });
    expect(pickChannels([test, main], 'publish')).toEqual({
      options: [main, test],
      initialId: main.id,
    });
    expect(pickChannels([main, test], 'test').initialId).toBe(test.id);
    rememberChannel('publish', test.id);
    expect(pickChannels([test, main], 'publish').initialId).toBe(test.id);
    expect(pickChannels([test, main], 'publish', main.id).initialId).toBe(main.id);
    expect(pickChannels([], 'publish').initialId).toBeUndefined();
  });

  it('orders channels of the same kind by position after the remembered channel is removed', async () => {
    const repository = createFakeChannelRepository();
    const first = await repository.create({
      title: 'First',
      chat_id: '@first_channel',
      is_test: false,
    });
    const second = await repository.create({
      title: 'Second',
      chat_id: '@second_channel',
      is_test: false,
    });
    rememberChannel('publish', 'removed-channel');
    expect(pickChannels([second, first], 'publish')).toEqual({
      options: [first, second],
      initialId: first.id,
    });
  });

  it('can pick a channel when the browser denies storage access', async () => {
    const repository = createFakeChannelRepository();
    const main = await repository.create({ title: 'Main', chat_id: '@main_chat', is_test: false });
    const deny = () => {
      throw new Error('Denied');
    };
    vi.stubGlobal('localStorage', { getItem: deny, setItem: deny, clear: () => undefined });
    expect(() => {
      rememberChannel('publish', main.id);
    }).not.toThrow();
    expect(pickChannels([main], 'publish').initialId).toBe(main.id);
  });
});

describe('schedule time', () => {
  const now = new Date(2030, 0, 1, 10, 31);

  it('rounds a future suggestion to the hour and converts local time to an ISO timestamp', () => {
    const next = new Date(2030, 0, 1, 12);
    expect(suggestScheduleTime(now)).toEqual(next);
    expect(toLocalInputValue(next)).toBe('2030-01-01T12:00');
    expect(parseScheduleTime('2030-01-01T12:00', now)).toEqual({ at: next.toISOString() });
  });

  it.each([
    ['', 'Choose a date and time.'],
    ['2030-99-99T12:00', 'Choose a date and time.'],
    ['2030-01-01T10:00', 'Choose a time in the future.'],
  ])('rejects %s', (value, error) => {
    expect(parseScheduleTime(value, now)).toEqual({ error });
  });
});

describe('publishing errors', () => {
  it.each([
    [new Error('Network failed'), 'Something unexpected'],
    [new PublishError('channel_access', 'Denied'), 'administrator'],
    [new PublishError('rate_limited', 'Flood'), 'Try again in a minute.'],
    [new PublishError('rate_limited', 'Flood', { retryAfter: 5 }), 'Try again in 5 seconds.'],
    [new PublishError('blocked', 'Post invalid'), 'Post invalid'],
    [
      new PublishError('blocked', 'Post invalid', {
        problems: [{ code: 'empty_body', message: 'Empty body' }],
      }),
      'tech part',
    ],
    [new PublishError('telegram', 'Bot error'), 'Bot error'],
    [new PublishError('conflict', 'State changed'), 'State changed'],
    [new PublishError('other', 'Unexpected'), 'Unexpected'],
  ])('describes %s', (error, description) => {
    expect(describePublishError(error, 'send').description).toContain(description);
  });
});

describe('blockedReason', () => {
  it('waits for the preview, lists problems, and clears when there are none', () => {
    expect(blockedReason(undefined)).toBe('Waiting for the post preview.');
    expect(blockedReason({ ...post, problems: [] })).toBeUndefined();
    expect(
      blockedReason({ ...post, problems: [{ code: 'no_cover', message: 'No cover' }] }),
    ).toMatch(/^Fix first: /);
  });
});
