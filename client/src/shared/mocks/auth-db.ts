const STORAGE_KEY = 'uyepress-mock-admin';

/** The mock admin session. */
export interface AuthDb {
  admin(): boolean;
  signIn(): void;
  signOut(): void;
}

export interface AuthDbOptions {
  /** Whether the session starts signed in; ignored with `storage`, which keeps the state. */
  readonly admin?: boolean;
  /** Keeps the session across page loads, like the session cookie. */
  readonly storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}

/** Creates the mock session; tests start signed in, the browser mocks keep it in `storage`. */
export function createAuthDb({ admin = true, storage }: AuthDbOptions = {}): AuthDb {
  let signedIn = admin;
  return {
    admin: () => (storage === undefined ? signedIn : storage.getItem(STORAGE_KEY) === 'true'),
    signIn: () => {
      signedIn = true;
      storage?.setItem(STORAGE_KEY, 'true');
    },
    signOut: () => {
      signedIn = false;
      storage?.removeItem(STORAGE_KEY);
    },
  };
}
