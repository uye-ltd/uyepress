import { authMe } from '@/shared/api';
import type { ApiClient } from '@/shared/api';

import type { SessionRepository } from '../model/repository';
import type { Session } from '../model/session';

/**
 * Session repository backed by `/api/v1/auth/me` and the gateway, which holds the session: the
 * browser has only its HTTP-only cookie.
 */
export function createHttpSessionRepository(client: ApiClient): SessionRepository {
  const me = async (): Promise<Session> => {
    const { data } = await authMe({ client, throwOnError: true });
    return { admin: data.admin, denied: data.denied ?? null, keycloak: data.keycloak === true };
  };
  return {
    me,
    signOut: async () => {
      await client.post({ url: '/auth/logout', throwOnError: true });
      return me();
    },
  };
}
