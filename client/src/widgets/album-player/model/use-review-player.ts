import { useEffect, useState } from 'react';

import { createAlbumPlayback, usePlaybackAdapters, usePlaybackState } from '@/entities/playback';
import type { AlbumService } from '@/entities/playback';

import { SERVICES } from './album-links';
import type { AlbumPlayerValue } from './player-context';
import { useAlbumLinks } from './use-album-links';
import { useCompilation } from './use-compilation';

/** Creates the player of a review; it stops when the review or the playing album's link changes. */
export function useReviewPlayer(reviewId: string): AlbumPlayerValue {
  const adapters = usePlaybackAdapters();
  const [playback] = useState(() => createAlbumPlayback(adapters));
  const [choice, setChoice] = useState<{ reviewId: string; service: AlbumService } | null>(null);
  const links = useAlbumLinks(reviewId);
  const compilation = useCompilation(reviewId);
  const playing = usePlaybackState(playback, (state) => state.album?.service);

  useEffect(
    () => () => {
      playback.stop();
    },
    [playback, reviewId],
  );
  useEffect(
    () => () => {
      playback.release();
    },
    [playback],
  );
  useEffect(() => {
    const url = playback.state.getState().album?.url;
    if (links !== null && url !== undefined && !Object.values(links).includes(url)) {
      playback.stop();
    }
  }, [playback, links]);

  const chosen = choice?.reviewId === reviewId ? choice.service : undefined;
  return {
    playback,
    links,
    compilation,
    // A link that appears while another service plays does not take over.
    service:
      [chosen, playing, ...SERVICES].find(
        (service) => service !== undefined && links?.[service] !== undefined,
      ) ?? null,
    selectService: (service) => {
      playback.stop();
      setChoice({ reviewId, service });
    },
  };
}
