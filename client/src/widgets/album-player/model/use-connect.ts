import { useMutation } from '@tanstack/react-query';

import { PlaybackError } from '@/entities/playback';
import type { PlaybackSignIn } from '@/entities/playback';
import { useSaveDrafts } from '@/features/autosave-review';

/** Leaves the page to sign in to a service once every edit is saved. */
export function useConnect(signIn: PlaybackSignIn) {
  const saveDrafts = useSaveDrafts();
  return useMutation({
    mutationFn: async () => {
      if (!(await saveDrafts())) {
        throw new PlaybackError('Your last edits are not saved. Save them, then connect.');
      }
      await signIn.start();
    },
  });
}
