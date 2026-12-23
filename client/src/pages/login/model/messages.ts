import type { Denial } from '@/entities/session';

/** Reasons the gateway gives for a failed sign-in, in `login_error`. */
export const LOGIN_ERRORS = ['denied', 'expired', 'failed', 'unavailable'] as const;

/** A reason of the gateway for a failed sign-in. */
export type LoginError = (typeof LOGIN_ERRORS)[number];

interface Message {
  readonly title: string;
  readonly message: string;
}

/** Explanations of a sign-in that did not work. */
export const LOGIN_ERROR_MESSAGES: Record<LoginError, Message> = {
  denied: { title: 'Sign-in cancelled', message: 'You are not signed in.' },
  expired: {
    title: 'The sign-in took too long',
    message: 'The page was open for more than 30 minutes. Sign in again.',
  },
  failed: {
    title: 'Sign-in did not work',
    message: 'The admin needs a passkey, or a password and a code from an authenticator app.',
  },
  unavailable: {
    title: 'Sign-in is unavailable',
    message: 'The sign-in service does not answer. Try again in a few minutes.',
  },
};

/** Explanations of a signed-in account that is not let in. */
export const DENIAL_MESSAGES: Record<Denial, Message> = {
  'role-required': {
    title: 'This account is not the admin',
    message: 'Sign out to use another account. A new role works within five minutes.',
  },
  'second-factor-required': {
    title: 'A second factor is missing',
    message: 'Sign out, then sign in with a passkey, or a password and a code.',
  },
};
