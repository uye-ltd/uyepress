import {
  channelsCheck,
  channelsCreate,
  channelsDelete,
  channelsList,
  channelsUpdate,
  isApiError,
} from '@/shared/api';
import type { ApiClient } from '@/shared/api';

import { ChannelNotFoundError, TelegramNotConfiguredError } from '../model/channel';
import type { ChannelRepository } from '../model/repository';

async function mapErrors<T>(id: string, request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (isApiError(error, 404)) {
      throw new ChannelNotFoundError(id);
    }
    if (isApiError(error, 503)) {
      throw new TelegramNotConfiguredError();
    }
    throw error;
  }
}

/** Channel repository backed by the `/api/v1/channels` endpoints. */
export function createHttpChannelRepository(client: ApiClient): ChannelRepository {
  return {
    list: async () => {
      const { data } = await channelsList({ client, throwOnError: true });
      return data;
    },
    create: async (input) => {
      const { data } = await channelsCreate({ client, body: input, throwOnError: true });
      return data;
    },
    update: async (id, changes) => {
      const { data } = await mapErrors(
        id,
        channelsUpdate({ client, path: { channel_id: id }, body: changes, throwOnError: true }),
      );
      return data;
    },
    remove: async (id) => {
      await mapErrors(id, channelsDelete({ client, path: { channel_id: id }, throwOnError: true }));
    },
    check: async (id) => {
      const { data } = await mapErrors(
        id,
        channelsCheck({ client, path: { channel_id: id }, throwOnError: true }),
      );
      return data;
    },
  };
}
