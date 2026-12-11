import type { ReactNode } from 'react';

import type { AlbumTrack } from '@/entities/playback';
import { Icon } from '@/shared/ui';

import { formatTime } from '../lib/format-time';
import { nameTrack } from '../lib/track-name';

import styles from './track-row.module.css';

export interface TrackRowProps {
  readonly track: AlbumTrack;
  readonly current: boolean;
  readonly playing: boolean;
  /** Whether to name the artist, if the service does. */
  readonly showArtist: boolean;
  /** Omit when the track cannot be played. */
  readonly onPlay: ((id: string) => void) | undefined;
}

/** Number of a track, or an icon on the current one. */
function TrackMark({
  position,
  current,
  playing,
}: {
  readonly position: number;
  readonly current: boolean;
  readonly playing: boolean;
}): ReactNode {
  return current ? (
    <Icon name={playing ? 'pause' : 'play'} size="sm" />
  ) : (
    String(position).padStart(2, '0')
  );
}

/** Button that plays a track, or pauses and resumes the current one. */
export function TrackRow({
  track,
  current,
  playing,
  showArtist,
  onPlay,
}: TrackRowProps): ReactNode {
  const name = nameTrack(track, showArtist);
  return (
    <button
      type="button"
      className={styles.track}
      data-lines={name.artist === null ? 1 : 2}
      title={track.playable ? name.full : `${name.full}: not available to stream`}
      disabled={onPlay === undefined}
      aria-current={current || undefined}
      onClick={() => onPlay?.(track.id)}
    >
      <span className={styles.detail}>
        <TrackMark position={track.position} current={current} playing={playing} />
      </span>
      <span className={styles.name}>
        <span className={styles.title}>{name.title}</span>
        {name.artist !== null && <span className={styles.artist}>{name.artist}</span>}
      </span>
      {track.duration_seconds > 0 && (
        <span className={styles.detail}>{formatTime(track.duration_seconds)}</span>
      )}
    </button>
  );
}
