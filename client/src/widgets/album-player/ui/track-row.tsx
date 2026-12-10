import type { ReactNode } from 'react';

import type { AlbumTrack } from '@/entities/playback';
import { Icon } from '@/shared/ui';

import { formatTime } from '../lib/format-time';

import styles from './track-row.module.css';

export interface TrackRowProps {
  readonly track: AlbumTrack;
  readonly current: boolean;
  readonly playing: boolean;
  /** Omit when the track cannot be played. */
  readonly onPlay: ((id: string) => void) | undefined;
}

/** Button that plays a track, or pauses and resumes the current one. */
export function TrackRow({ track, current, playing, onPlay }: TrackRowProps): ReactNode {
  return (
    <button
      type="button"
      className={styles.track}
      title={track.playable ? track.title : `${track.title}: not available to stream`}
      disabled={onPlay === undefined}
      aria-current={current || undefined}
      onClick={() => onPlay?.(track.id)}
    >
      <span className={styles.detail}>
        {current ? (
          <Icon name={playing ? 'pause' : 'play'} size="sm" />
        ) : (
          String(track.position).padStart(2, '0')
        )}
      </span>
      <span className={styles.title}>{track.title}</span>
      {track.duration_seconds > 0 && (
        <span className={styles.detail}>{formatTime(track.duration_seconds)}</span>
      )}
    </button>
  );
}
