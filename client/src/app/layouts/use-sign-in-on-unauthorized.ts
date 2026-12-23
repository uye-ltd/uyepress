import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';

import { getDenial, sessionKeys } from '@/entities/session';
import type { Session } from '@/entities/session';
import { isApiError } from '@/shared/api';

/**
 * Opens the sign-in page, then this page again, once any admin request answers 401, or 403 for an
 * account that lost its access.
 */
export function useSignInOnUnauthorized(): void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();
  useEffect(() => {
    const signIn = (error: unknown): void => {
      const denied = getDenial(error);
      if (!isApiError(error, 401) && denied === null) {
        return;
      }
      queryClient.setQueryData<Session>(
        sessionKeys.me(),
        (session) => session && { ...session, admin: false, denied },
      );
      void navigate({
        to: '/admin/login',
        search: { next: router.state.location.href },
        replace: true,
      });
    };
    const queries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') {
        signIn(event.action.error);
      }
    });
    const mutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') {
        signIn(event.action.error);
      }
    });
    return () => {
      queries();
      mutations();
    };
  }, [queryClient, navigate, router]);
}
