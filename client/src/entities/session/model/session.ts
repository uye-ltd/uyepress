/** What the server knows about the visitor: whether they are signed in as the admin. */
export interface Session {
  readonly admin: boolean;
}

/** Raised when the admin password is wrong. */
export class WrongPasswordError extends Error {
  override readonly name = 'WrongPasswordError';

  constructor() {
    super('Wrong password');
  }
}
