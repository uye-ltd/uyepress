import { useMutation, useQueryClient } from '@tanstack/react-query';

import { sessionKeys, useSessionRepository } from '@/entities/session';

/** Signs in as the admin and stores the new session. */
export function useSignIn() {
  const repository = useSessionRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (password: string) => repository.signIn(password),
    onSuccess: (session) => {
      queryClient.setQueryData(sessionKeys.me(), session);
    },
  });
}
