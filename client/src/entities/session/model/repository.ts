import type { Session } from './session';

/**
 * Port for the admin session. `me` never fails for a visitor without a session; `signIn` throws
 * `WrongPasswordError` for a wrong password. `signOut` ends the password session and the one of
 * the gateway.
 */
export interface SessionRepository {
  me(): Promise<Session>;
  signIn(password: string): Promise<Session>;
  signOut(): Promise<Session>;
}
