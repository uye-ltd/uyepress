import { queryOptions } from '@tanstack/react-query';

import type { SessionRepository } from './repository';

/** Query keys for the session; sign-in and sign-out write `sessionKeys.me()`. */
export const sessionKeys = {
  all: ['session'] as const,
  me: () => [...sessionKeys.all, 'me'] as const,
};

/** Query options for the session read through `repository`. */
export const sessionQueries = {
  me: (repository: SessionRepository) =>
    queryOptions({ queryKey: sessionKeys.me(), queryFn: () => repository.me() }),
};
