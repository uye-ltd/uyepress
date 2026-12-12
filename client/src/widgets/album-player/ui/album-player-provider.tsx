import type { ReactNode } from 'react';

import { AlbumPlayerContextProvider } from '../model/player-context';
import { useReviewPlayer } from '../model/use-review-player';

/** Keeps the player of a review, so that music outlives the views inside. */
export function AlbumPlayerProvider({
  reviewId,
  children,
}: {
  readonly reviewId: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <AlbumPlayerContextProvider value={useReviewPlayer(reviewId)}>
      {children}
    </AlbumPlayerContextProvider>
  );
}
