import { useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useSession } from '@/entities/session';
import type { Denial } from '@/entities/session';
import { keepDrafts } from '@/features/autosave-review';
import { AccountSignInLink, SignInForm } from '@/features/sign-in';
import { SignOutButton } from '@/features/sign-out';
import { ErrorState, Panel } from '@/shared/ui';

import { DENIAL_MESSAGES, LOGIN_ERROR_MESSAGES } from '../model/messages';
import { nextAdminPath } from '../model/search';

import styles from './login-page.module.css';

/** Why the signed-in account is not let in; it has to sign out before it can try another way. */
function Denied({ reason }: { readonly reason: Denial }): ReactNode {
  return (
    <>
      <ErrorState {...DENIAL_MESSAGES[reason]} />
      <SignOutButton onSignedOut={() => undefined} />
    </>
  );
}

/** The ways to sign in: through Keycloak unless the server has it off, and with the password. */
function SignInOptions({ next }: { readonly next: string }): ReactNode {
  const navigate = useNavigate();
  const session = useSession();
  return (
    <>
      {session.data?.keycloak !== false && (
        <Panel label="Sign in with your account">
          <AccountSignInLink next={next} onLeave={keepDrafts} />
        </Panel>
      )}
      <Panel label="Sign in">
        <SignInForm
          onSignedIn={() => {
            void navigate({ href: next, replace: true });
          }}
        />
      </Panel>
    </>
  );
}

/**
 * Sign-in of the admin; it then opens the admin page that asked for it. The sign-in through
 * Keycloak starts only when the admin asks for it, so a failure never leads to a loop.
 */
export function LoginPage(): ReactNode {
  const { next, login_error: failure } = useSearch({ strict: false });
  const session = useSession();
  const denied = session.data?.denied ?? null;
  const loginError = failure ?? (session.isError ? 'unavailable' : undefined);
  return (
    <section className={styles.page} aria-labelledby="login-title">
      <h1 id="login-title" className={styles.title}>
        Admin sign-in
      </h1>
      {denied === null ? (
        <>
          {loginError !== undefined && <ErrorState {...LOGIN_ERROR_MESSAGES[loginError]} />}
          <SignInOptions next={nextAdminPath(next)} />
        </>
      ) : (
        <Denied reason={denied} />
      )}
    </section>
  );
}
