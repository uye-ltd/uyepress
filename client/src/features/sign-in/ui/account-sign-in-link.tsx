import type { ReactNode } from 'react';

import { ButtonLink } from '@/shared/ui';

export interface AccountSignInLinkProps {
  /** The page to open after signing in. */
  readonly next: string;
  /** Runs before the browser leaves the application, for example to keep unsaved edits. */
  readonly onLeave: () => void;
}

/** Leaves for the sign-in through Keycloak, which the gateway in front of the API starts. */
export function AccountSignInLink({ next, onLeave }: AccountSignInLinkProps): ReactNode {
  return (
    <ButtonLink
      variant="primary"
      render={
        <a
          href={`/auth/login?next=${encodeURIComponent(next)}`}
          title="Opens the sign-in service"
          onClick={onLeave}
        />
      }
    >
      Sign in with your account
    </ButtonLink>
  );
}
