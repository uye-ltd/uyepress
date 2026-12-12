import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';

import { sessionKeys } from '@/entities/session';
import { isApiError } from '@/shared/api';

/** Opens the sign-in page, then this page again, once any admin request answers 401. */
export function useSignInOnUnauthorized(): void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();
  useEffect(() => {
    const signIn = (error: unknown): void => {
      if (!isApiError(error, 401)) {
        return;
      }
      queryClient.setQueryData(sessionKeys.me(), { admin: false });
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
