import type { Session } from './session';

/** Port for the admin session. `me` never fails for a visitor without a session. */
export interface SessionRepository {
  me(): Promise<Session>;
  /** Ends the session here and in Keycloak. */
  signOut(): Promise<Session>;
}
