import { describe, expect, it } from 'vitest';

import { WrongPasswordError } from '@/entities/session';
import type { SessionRepository } from '@/entities/session';
import { MOCK_ADMIN_PASSWORD } from '@/shared/mocks';

/** In-memory `SessionRepository` with the mock password; signed out unless `admin`. */
export function createFakeSessionRepository(admin = false): SessionRepository {
  let signedIn = admin;
  return {
    me: () => Promise.resolve({ admin: signedIn }),
    signIn: (password) =>
      Promise.resolve().then(() => {
        if (password !== MOCK_ADMIN_PASSWORD) {
          throw new WrongPasswordError();
        }
        signedIn = true;
        return { admin: true };
      }),
    signOut: () =>
      Promise.resolve().then(() => {
        signedIn = false;
        return { admin: false };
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

      await expect(repository.me()).resolves.toEqual({ admin: false });
      await expect(repository.signIn(MOCK_ADMIN_PASSWORD)).resolves.toEqual({ admin: true });
      await expect(repository.me()).resolves.toEqual({ admin: true });
      await expect(repository.signOut()).resolves.toEqual({ admin: false });
      await expect(repository.me()).resolves.toEqual({ admin: false });
    });

    it('refuses a wrong password', async () => {
      await expect(create().signIn('wrong')).rejects.toBeInstanceOf(WrongPasswordError);
    });
  });
}
