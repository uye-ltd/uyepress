import type { ReactNode } from 'react';

import { getErrorMessage } from '@/shared/api';
import { Button, useToast } from '@/shared/ui';

import { useSignOut } from '../model/use-sign-out';

export interface SignOutButtonProps {
  /** Runs once the session has ended, for example to leave the admin pages. */
  readonly onSignedOut: () => void;
}

/** Button that ends the admin session; a failure shows a toast. */
export function SignOutButton({ onSignedOut }: SignOutButtonProps): ReactNode {
  const signOut = useSignOut();
  const toast = useToast();
  return (
    <Button
      variant="secondary"
      disabled={signOut.isPending}
      onClick={() => {
        signOut.mutate(undefined, {
          onSuccess: onSignedOut,
          onError: (error) => {
            toast.show({
              title: 'Could not sign out',
              description: getErrorMessage(error),
              type: 'error',
            });
          },
        });
      }}
    >
      Sign out
    </Button>
  );
}
