import { describe, expect, it } from 'vitest';

import { WrongPasswordError } from '@/entities/session';
import type { Session, SessionRepository } from '@/entities/session';
import { MOCK_ADMIN_PASSWORD } from '@/shared/mocks';

/**
 * In-memory `SessionRepository` with the mock password; signed out unless `admin`. Without
 * `keycloak` it is a server that knows only the password, as in local development.
 */
export function createFakeSessionRepository(
  admin = false,
  { denied = null, keycloak = false }: Partial<Session> = {},
): SessionRepository {
  let session: Session = { admin, denied, keycloak };
  return {
    me: () => Promise.resolve(session),
    signIn: (password) =>
      Promise.resolve().then(() => {
        if (password !== MOCK_ADMIN_PASSWORD) {
          throw new WrongPasswordError();
        }
        session = { ...session, admin: true };
        return session;
      }),
    signOut: () =>
      Promise.resolve().then(() => {
        session = { ...session, admin: false, denied: null };
        return session;
      }),
  };
}

/** Behavior every `SessionRepository` shares; `create` must start signed out. */
export function describeSessionRepositoryContract(
  name: string,
  create: () => SessionRepository,
): void {
  describe(`${name} satisfies the SessionRepository contract`, () => {
    it('signs in with the right password and out again', async () => {
      const repository = create();

      await expect(repository.me()).resolves.toMatchObject({ admin: false });
      await expect(repository.signIn(MOCK_ADMIN_PASSWORD)).resolves.toMatchObject({ admin: true });
      await expect(repository.me()).resolves.toMatchObject({ admin: true });
      await expect(repository.signOut()).resolves.toMatchObject({ admin: false });
      await expect(repository.me()).resolves.toMatchObject({ admin: false });
    });

    it('refuses a wrong password', async () => {
      await expect(create().signIn('wrong')).rejects.toBeInstanceOf(WrongPasswordError);
    });
  });
}
