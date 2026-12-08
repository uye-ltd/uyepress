import { queryOptions } from '@tanstack/react-query';

import type { ChannelRepository } from './repository';

/** Query keys for channels; invalidate `channelKeys.all` after any change. */
export const channelKeys = {
  all: ['channels'] as const,
  list: () => [...channelKeys.all, 'list'] as const,
};

/** Query options for channels read through `repository`. */
export const channelQueries = {
  list: (repository: ChannelRepository) =>
    queryOptions({
      queryKey: channelKeys.list(),
      queryFn: () => repository.list(),
    }),
};
