import type { ReactNode } from 'react';

import type { AlbumTrack } from '@/entities/playback';

import { TrackRow } from './track-row';

import styles from './track-list.module.css';

export interface TrackListProps {
  readonly tracks: readonly AlbumTrack[];
  readonly currentId: string | undefined;
  /** Whether the current track plays. */
  readonly playing: boolean;
  /** Whether to name the artist of each track. */
  readonly showArtists: boolean;
  /** Omit when the tracks cannot be played. */
  readonly onPlay: ((id: string) => void) | undefined;
}

/** All tracks of the album; scrolls when the player is too short. */
export function TrackList({
  tracks,
  currentId,
  playing,
  showArtists,
  onPlay,
}: TrackListProps): ReactNode {
  // Safari does not scroll a list by keyboard when none of its buttons takes the focus.
  const inert = onPlay === undefined || !tracks.some((track) => track.playable);
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the list scrolls by keyboard only when it takes focus
    <ol className={styles.list} aria-label="Tracks" tabIndex={inert ? 0 : undefined}>
      {tracks.map((track) => (
        <li key={track.id} className={styles.item}>
          <TrackRow
            track={track}
            current={track.id === currentId}
            playing={playing}
            showArtist={showArtists}
            onPlay={track.playable ? onPlay : undefined}
          />
        </li>
      ))}
    </ol>
  );
}
