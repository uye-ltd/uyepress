import { useMutation, useQueryClient } from '@tanstack/react-query';

import { sessionKeys, useSessionRepository } from '@/entities/session';

/** Ends the admin session; admin routes then ask to sign in again. */
export function useSignOut() {
  const repository = useSessionRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => repository.signOut(),
    onSuccess: (session) => {
      queryClient.setQueryData(sessionKeys.me(), session);
    },
  });
}
