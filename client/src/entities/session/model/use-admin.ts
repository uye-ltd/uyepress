import { useQuery } from '@tanstack/react-query';

import { sessionQueries } from './queries';
import { useSessionRepository } from './repository-context';

/** Whether the visitor is signed in as the admin; false until the session is known. */
export function useIsAdmin(): boolean {
  const session = useQuery(sessionQueries.me(useSessionRepository()));
  return session.data?.admin === true;
}
