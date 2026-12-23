/** The admin password of the mocks. */
export const MOCK_ADMIN_PASSWORD = 'admin';

const STORAGE_KEY = 'uyepress-mock-admin';

/** The mock admin session. */
export interface AuthDb {
  admin(): boolean;
  /** Starts the session when the password is right. */
  signIn(password: string): boolean;
  /** Starts the session like a sign-in through Keycloak. */
  signInWithAccount(): void;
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
  const set = (value: boolean): void => {
    signedIn = value;
    if (value) {
      storage?.setItem(STORAGE_KEY, 'true');
    } else {
      storage?.removeItem(STORAGE_KEY);
    }
  };
  return {
    admin: () => (storage === undefined ? signedIn : storage.getItem(STORAGE_KEY) === 'true'),
    signIn: (password) => {
      const right = password === MOCK_ADMIN_PASSWORD;
      if (right) {
        set(true);
      }
      return right;
    },
    signInWithAccount: () => {
      set(true);
    },
    signOut: () => {
      set(false);
    },
  };
}
