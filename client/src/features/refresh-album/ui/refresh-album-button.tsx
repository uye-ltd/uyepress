import type { ReactNode } from 'react';

import { getErrorMessage } from '@/shared/api';
import { IconButton, useToast } from '@/shared/ui';

import { useRefreshAlbum } from '../model/use-refresh-album';

export interface RefreshAlbumButtonProps {
  /** Album page whose tracks are read again. */
  readonly url: string;
}

/** Icon button that reloads the tracks of an album and keeps the shown list when that fails. */
export function RefreshAlbumButton({ url }: RefreshAlbumButtonProps): ReactNode {
  const { mutate, isPending } = useRefreshAlbum(url);
  const toast = useToast();
  return (
    <IconButton
      label="Refresh tracks"
      icon="refresh"
      disabled={isPending}
      // Keeps the keyboard focus while the list loads.
      focusableWhenDisabled
      aria-busy={isPending}
      onClick={() => {
        mutate(undefined, {
          onError: (error) => {
            toast.show({
              title: 'Could not refresh the tracks',
              description: getErrorMessage(error),
              type: 'error',
            });
          },
        });
      }}
    />
  );
}
