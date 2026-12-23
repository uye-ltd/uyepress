import { apiSchemas, getProblemType, isApiError } from '@/shared/api';
import type { Denial } from '@/shared/api';

export type { Denial };

/** What the server knows about the visitor, and how the admin can sign in. */
export interface Session {
  readonly admin: boolean;
  /** Why the account signed in through Keycloak is not let in; null without such an account. */
  readonly denied: Denial | null;
  /** Whether the server accepts a sign-in through Keycloak. */
  readonly keycloak: boolean;
}

/** Raised when the admin password is wrong. */
export class WrongPasswordError extends Error {
  override readonly name = 'WrongPasswordError';

  constructor() {
    super('Wrong password');
  }
}

/** Returns why the server refused the signed-in account, or null for any other error. */
export function getDenial(error: unknown): Denial | null {
  return isApiError(error, 403)
    ? (apiSchemas.zDenial.safeParse(getProblemType(error)).data ?? null)
    : null;
}
