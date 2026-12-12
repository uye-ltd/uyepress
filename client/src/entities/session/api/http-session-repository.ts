import { authLogin, authLogout, authMe, isApiError } from '@/shared/api';
import type { ApiClient } from '@/shared/api';

import type { SessionRepository } from '../model/repository';
import { WrongPasswordError } from '../model/session';

/** Session repository backed by `/api/v1/auth`; the session itself is an HTTP-only cookie. */
export function createHttpSessionRepository(client: ApiClient): SessionRepository {
  return {
    me: async () => {
      const { data } = await authMe({ client, throwOnError: true });
      return data;
    },
    signIn: async (password) => {
      try {
        const { data } = await authLogin({ client, body: { password }, throwOnError: true });
        return data;
      } catch (error) {
        throw isApiError(error, 401) ? new WrongPasswordError() : error;
      }
    },
    signOut: async () => {
      const { data } = await authLogout({ client, throwOnError: true });
      return data;
    },
  };
}
