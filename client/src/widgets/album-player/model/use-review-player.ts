import { useSaveDrafts } from '@/features/autosave-review';

import type { AlbumPlayerValue } from './player-context';
import { useAlbumLinks } from './use-album-links';
import { useAlbumPlayerValue } from './use-album-player';
import { useCompilation } from './use-compilation';

/** Creates the player of a review being edited: links follow the draft, and sign-in saves it first. */
export function useReviewPlayer(reviewId: string): AlbumPlayerValue {
  const saveDrafts = useSaveDrafts();
  return useAlbumPlayerValue({
    ownerId: reviewId,
    links: useAlbumLinks(reviewId),
    compilation: useCompilation(reviewId),
    refreshable: true,
    beforeSignIn: saveDrafts,
  });
}
