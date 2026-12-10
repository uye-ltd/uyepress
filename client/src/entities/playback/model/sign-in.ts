import { createStore, useStore } from 'zustand';
import type { StoreApi } from 'zustand';

/** Whether the user is signed in to a service. */
export interface SignInState {
  readonly status: 'signed-out' | 'signing-in' | 'signed-in';
  /** Why the last sign-in or session ended, in words for the user. */
  readonly problem: string | null;
}

/** Sign-in a service requires before it plays. */
export interface PlaybackSignIn {
  readonly state: Pick<StoreApi<SignInState>, 'getState' | 'getInitialState' | 'subscribe'>;
  /** Resolves to why the user cannot sign in here, or null. */
  readonly obstacle: () => Promise<string | null>;
  /** Leaves the page for the sign-in form of the service; call it only when the user asks. */
  readonly start: () => Promise<void>;
}

const NOT_NEEDED = createStore<SignInState>()(() => ({ status: 'signed-in', problem: null }));

/** Reads the sign-in state; a service without sign-in counts as signed in. */
export function useSignInState(signIn: PlaybackSignIn | undefined): SignInState {
  return useStore(signIn?.state ?? NOT_NEEDED);
}
