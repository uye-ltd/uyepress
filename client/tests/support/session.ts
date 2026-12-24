import { describe, expect, it } from 'vitest';

import type { Session, SessionRepository } from '@/entities/session';

/** In-memory `SessionRepository`; signed out unless `admin`. */
export function createFakeSessionRepository(
  admin = false,
  { denied = null, keycloak = true }: Partial<Session> = {},
): SessionRepository {
  let session: Session = { admin, denied, keycloak };
  return {
    me: () => Promise.resolve(session),
    signOut: () =>
      Promise.resolve().then(() => {
        session = { ...session, admin: false, denied: null };
        return session;
      }),
  };
}

/** Behavior every `SessionRepository` shares; `create` must start signed in. */
export function describeSessionRepositoryContract(
  name: string,
  create: () => SessionRepository,
): void {
  describe(`${name} satisfies the SessionRepository contract`, () => {
    it('knows the admin until the sign-out', async () => {
      const repository = create();
      const signedOut = { admin: false, denied: null, keycloak: true };

      await expect(repository.me()).resolves.toEqual({ ...signedOut, admin: true });
      await expect(repository.signOut()).resolves.toEqual(signedOut);
      await expect(repository.me()).resolves.toEqual(signedOut);
    });
  });
}
