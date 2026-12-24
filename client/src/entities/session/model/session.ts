import { apiSchemas, getProblemType, isApiError } from '@/shared/api';
import type { Denial } from '@/shared/api';

export type { Denial };

/** What the server knows about the visitor. */
export interface Session {
  readonly admin: boolean;
  /** Why the account signed in through Keycloak is not let in; null without such an account. */
  readonly denied: Denial | null;
  /** Whether the server has a login; a local one may treat everybody as the admin. */
  readonly keycloak: boolean;
}

/** Returns why the server refused the signed-in account, or null for any other error. */
export function getDenial(error: unknown): Denial | null {
  return isApiError(error, 403)
    ? (apiSchemas.zDenial.safeParse(getProblemType(error)).data ?? null)
    : null;
}
