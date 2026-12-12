import { describe, expect, it } from 'vitest';

import { ChannelNotFoundError, isChatId } from '@/entities/channel';
import type { Channel, ChannelCheck, ChannelRepository } from '@/entities/channel';

/** In-memory `ChannelRepository`; `check` answers `checkResult` or rejects with it. */
export function createFakeChannelRepository(
  seed: readonly Channel[] = [],
  checkResult: ChannelCheck | Error = {
    ok: true,
    title: 'Uye',
    username: 'uyepress',
    chat_type: 'channel',
    problems: [],
  },
): ChannelRepository {
  let channels = [...seed];
  let next = 1;
  const find = (id: string): Channel => {
    const channel = channels.find((candidate) => candidate.id === id);
    if (channel === undefined) {
      throw new ChannelNotFoundError(id);
    }
    return channel;
  };
  const validate = (channel: Channel): Channel => {
    if (channel.title.trim() === '' || !isChatId(channel.chat_id)) {
      throw new Error('Invalid channel');
    }
    return channel;
  };
  return {
    list: () => Promise.resolve([...channels].sort((a, b) => a.position - b.position)),
    create: (input) =>
      Promise.resolve().then(() => {
        const channel = validate({
          id: `channel-new-${String(next++)}`,
          title: input.title.trim(),
          chat_id: input.chat_id.trim(),
          is_test: input.is_test,
          position: Math.max(-1, ...channels.map((item) => item.position)) + 1,
          created_at: '2026-01-02T00:00:00.000Z',
        });
        channels = [...channels, channel];
        return channel;
      }),
    update: (id, changes) =>
      Promise.resolve().then(() => {
        const channel = validate({ ...find(id), ...changes });
        channels = channels.map((item) => (item.id === id ? channel : item));
        return channel;
      }),
    remove: (id) =>
      Promise.resolve().then(() => {
        find(id);
        channels = channels.filter((item) => item.id !== id);
      }),
    check: (id) =>
      Promise.resolve().then(() => {
        find(id);
        if (checkResult instanceof Error) {
          throw checkResult;
        }
        return checkResult;
      }),
  };
}

const MISSING_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

/** Behaviour every `ChannelRepository` adapter must share; `create` returns an empty repository. */
export function describeChannelRepositoryContract(
  name: string,
  create: () => ChannelRepository,
): void {
  describe(`${name} satisfies the ChannelRepository contract`, () => {
    it('creates channels last in the list', async () => {
      const repository = create();
      await repository.create({ title: 'Main', chat_id: '@uyepress', is_test: false });
      await repository.create({ title: ' Test ', chat_id: '-1001234567890', is_test: true });

      await expect(repository.list()).resolves.toMatchObject([
        { title: 'Main', chat_id: '@uyepress', is_test: false, position: 0 },
        { title: 'Test', chat_id: '-1001234567890', is_test: true, position: 1 },
      ]);
    });

    it('updates and removes a channel', async () => {
      const repository = create();
      const { id } = await repository.create({
        title: 'Main',
        chat_id: '@uyepress',
        is_test: false,
      });

      await expect(repository.update(id, { title: 'Renamed', position: 4 })).resolves.toMatchObject(
        { title: 'Renamed', position: 4 },
      );
      await repository.remove(id);
      await expect(repository.list()).resolves.toEqual([]);
    });

    it('rejects an invalid chat ID', async () => {
      await expect(
        create().create({ title: 'Main', chat_id: 'uyepress', is_test: false }),
      ).rejects.toThrow();
    });

    it('checks a channel', async () => {
      const repository = create();
      const { id } = await repository.create({
        title: 'Main',
        chat_id: '@uyepress',
        is_test: false,
      });

      await expect(repository.check(id)).resolves.toMatchObject({ ok: true, problems: [] });
    });

    it('throws ChannelNotFoundError for a missing channel', async () => {
      const repository = create();

      await expect(repository.update(MISSING_ID, { title: 'X' })).rejects.toThrow(
        ChannelNotFoundError,
      );
      await expect(repository.remove(MISSING_ID)).rejects.toThrow(ChannelNotFoundError);
      await expect(repository.check(MISSING_ID)).rejects.toThrow(ChannelNotFoundError);
    });
  });
}
