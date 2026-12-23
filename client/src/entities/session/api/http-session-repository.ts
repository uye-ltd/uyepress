import { authLogin, authLogout, authMe, isApiError } from '@/shared/api';
import type { ApiClient, AuthState } from '@/shared/api';

import type { SessionRepository } from '../model/repository';
import { WrongPasswordError } from '../model/session';
import type { Session } from '../model/session';

/** Fills in what an older server does not send. */
function toSession({ admin, denied, keycloak }: AuthState): Session {
  return { admin, denied: denied ?? null, keycloak: keycloak === true };
}

/** Ends the session of the gateway; there is nothing to end where no gateway answers. */
async function endGatewaySession(client: ApiClient): Promise<void> {
  try {
    await client.post({ url: '/auth/logout', throwOnError: true });
  } catch (error) {
    if (!isApiError(error, 404) && !isApiError(error, 405)) {
      throw error;
    }
  }
}

/**
 * Session repository backed by `/api/v1/auth`. The session itself is an HTTP-only cookie: the one
 * of the password, or the one of the gateway that signs in through Keycloak.
 */
export function createHttpSessionRepository(client: ApiClient): SessionRepository {
  return {
    me: async () => {
      const { data } = await authMe({ client, throwOnError: true });
      return toSession(data);
    },
    signIn: async (password) => {
      try {
        const { data } = await authLogin({ client, body: { password }, throwOnError: true });
        return toSession(data);
      } catch (error) {
        throw isApiError(error, 401) ? new WrongPasswordError() : error;
      }
    },
    signOut: async () => {
      const { data } = await authLogout({ client, throwOnError: true });
      const session = toSession(data);
      if (session.keycloak) {
        await endGatewaySession(client);
      }
      return session;
    },
  };
}
