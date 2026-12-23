import { useQuery } from '@tanstack/react-query';

import { sessionQueries } from './queries';
import { useSessionRepository } from './repository-context';

/** Reads the session; it stays undefined while the server cannot tell. */
export function useSession() {
  return useQuery(sessionQueries.me(useSessionRepository()));
}

/** Whether the visitor is signed in as the admin; false until the session is known. */
export function useIsAdmin(): boolean {
  return useSession().data?.admin === true;
}
