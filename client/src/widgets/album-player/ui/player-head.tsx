import type { ReactNode } from 'react';

import { getPlaybackErrorMessage } from '@/entities/playback';
import type { Album, AlbumTrack } from '@/entities/playback';

import { SERVICE_NAMES } from '../model/album-links';
import { useAlbumPlayer } from '../model/player-context';

import { PlayerNotice } from './player-notice';
import { SeekBar } from './seek-bar';

export interface PlayerHeadProps {
  readonly album: Album;
  readonly track: AlbumTrack | undefined;
  readonly error: unknown;
  /** Button shown with a failure. */
  readonly action: ReactNode;
}

/** The line under the buttons: the seek bar, or why nothing plays. */
export function PlayerHead({ album, track, error, action }: PlayerHeadProps): ReactNode {
  const { playback } = useAlbumPlayer();
  if (!playback.canPlay(album.service)) {
    return (
      <PlayerNotice>{SERVICE_NAMES[album.service]} playback is not available yet</PlayerNotice>
    );
  }
  if (track === undefined) {
    return <PlayerNotice>No track of this album can be played</PlayerNotice>;
  }
  if (error !== null) {
    return (
      <PlayerNotice alert action={action}>
        {getPlaybackErrorMessage(error)}
      </PlayerNotice>
    );
  }
  return <SeekBar key={track.id} album={album} track={track} />;
}
