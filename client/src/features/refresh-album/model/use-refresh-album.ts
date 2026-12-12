import { useMutation, useQueryClient } from '@tanstack/react-query';

import { albumQueries, useAlbumRepository } from '@/entities/playback';

/** Reads the track list of an album from the streaming service again and replaces the shown one. */
export function useRefreshAlbum(url: string) {
  const repository = useAlbumRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => repository.tracks(url, { refresh: true }),
    onSuccess: (album) => {
      queryClient.setQueryData(albumQueries.tracks(repository, url).queryKey, album);
    },
  });
}
