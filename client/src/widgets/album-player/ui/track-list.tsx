import type { ReactNode } from 'react';

import type { AlbumTrack } from '@/entities/playback';

import { TrackRow } from './track-row';

import styles from './track-list.module.css';

export interface TrackListProps {
  readonly tracks: readonly AlbumTrack[];
  readonly currentId: string | undefined;
  /** Whether the current track plays. */
  readonly playing: boolean;
  /** Omit when the tracks cannot be played. */
  readonly onPlay: ((id: string) => void) | undefined;
}

/** All tracks of the album; scrolls when the player is too short. */
export function TrackList({ tracks, currentId, playing, onPlay }: TrackListProps): ReactNode {
  return (
    <ol className={styles.list} aria-label="Tracks">
      {tracks.map((track) => (
        <li key={track.id} className={styles.item}>
          <TrackRow
            track={track}
            current={track.id === currentId}
            playing={playing}
            onPlay={track.playable ? onPlay : undefined}
          />
        </li>
      ))}
    </ol>
  );
}
