import { useEffect, useState } from 'react';

import { createAlbumPlayback, usePlaybackAdapters, usePlaybackState } from '@/entities/playback';
import type { AlbumService } from '@/entities/playback';

import { SERVICES } from './album-links';
import type { AlbumLinks } from './album-links';
import type { AlbumPlayerValue } from './player-context';

export interface AlbumPlayerOptions {
  /** What the player belongs to, such as a review; it stops when this changes. */
  readonly ownerId: string;
  /** Null until the links are known. */
  readonly links: AlbumLinks | null;
  readonly compilation: boolean;
  readonly refreshable: boolean;
  readonly beforeSignIn: () => Promise<boolean>;
}

/** Creates a player; it stops when its owner or the playing album's link changes. */
export function useAlbumPlayerValue({
  ownerId,
  links,
  compilation,
  refreshable,
  beforeSignIn,
}: AlbumPlayerOptions): AlbumPlayerValue {
  const adapters = usePlaybackAdapters();
  const [playback] = useState(() => createAlbumPlayback(adapters));
  const [choice, setChoice] = useState<{ ownerId: string; service: AlbumService } | null>(null);
  const playing = usePlaybackState(playback, (state) => state.album?.service);

  useEffect(
    () => () => {
      playback.stop();
    },
    [playback, ownerId],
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

  const chosen = choice?.ownerId === ownerId ? choice.service : undefined;
  return {
    playback,
    links,
    compilation,
    refreshable,
    beforeSignIn,
    // A link that appears while another service plays does not take over.
    service:
      [chosen, playing, ...SERVICES].find(
        (service) => service !== undefined && links?.[service] !== undefined,
      ) ?? null,
    selectService: (service) => {
      playback.stop();
      setChoice({ ownerId, service });
    },
  };
}
