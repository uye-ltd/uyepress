import { useMutation, useQueryClient } from '@tanstack/react-query';

import { coverKeys, useCoverRepository } from '@/entities/cover';
import type { Cover } from '@/entities/cover';
import { reviewKeys } from '@/entities/review';

/** Accepted image types of a cover upload. */
export const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** Uploads a cover and adds it to the cached list; the server selects it when the review has none. */
export function useUploadCover(reviewId: string) {
  const repository = useCoverRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => repository.upload(reviewId, file),
    onSuccess: (cover) => {
      queryClient.setQueryData<readonly Cover[]>(coverKeys.list(reviewId), (covers) => [
        ...(covers ?? []).filter((item) => item.id !== cover.id),
        cover,
      ]);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: coverKeys.list(reviewId) }),
        queryClient.invalidateQueries({ queryKey: reviewKeys.detail(reviewId) }),
        queryClient.invalidateQueries({ queryKey: reviewKeys.lists() }),
      ]),
  });
}
