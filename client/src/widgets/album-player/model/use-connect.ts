import { useMutation } from '@tanstack/react-query';

import { PlaybackError } from '@/entities/playback';
import type { PlaybackSignIn } from '@/entities/playback';

import { useAlbumPlayer } from './player-context';

/** Leaves the page to sign in to a service once the player allows it, such as when every edit is saved. */
export function useConnect(signIn: PlaybackSignIn) {
  const { beforeSignIn } = useAlbumPlayer();
  return useMutation({
    mutationFn: async () => {
      if (!(await beforeSignIn())) {
        throw new PlaybackError('Your last edits are not saved. Save them, then connect.');
      }
      await signIn.start();
    },
  });
}
