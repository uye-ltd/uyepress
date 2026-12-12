import { useState } from 'react';
import type { ReactNode } from 'react';

import { usePlaybackState } from '@/entities/playback';
import type { Album, AlbumTrack, PlaybackState } from '@/entities/playback';
import { Slider } from '@/shared/ui';

import { formatTime } from '../lib/format-time';
import { useAlbumPlayer } from '../model/player-context';

import styles from './seek-bar.module.css';

/** Position in the track: the only part that renders as the track plays. */
export function SeekBar({
  album,
  track,
}: {
  readonly album: Album;
  readonly track: AlbumTrack;
}): ReactNode {
  const { playback } = useAlbumPlayer();
  const [dragged, setDragged] = useState<number | null>(null);
  const isLoaded = (state: PlaybackState): boolean =>
    state.album?.url === album.url && state.trackId === track.id;
  const position = usePlaybackState(playback, (state) =>
    isLoaded(state) ? Math.floor(state.position) : 0,
  );
  const duration = usePlaybackState(playback, (state) =>
    Math.floor(isLoaded(state) ? state.duration : track.duration_seconds),
  );
  const shown = Math.min(dragged ?? position, duration);
  return (
    <div className={styles.seek}>
      <span>{formatTime(shown)}</span>
      <Slider
        label="Seek"
        value={shown}
        max={Math.max(duration, 1)}
        disabled={duration === 0}
        formatValue={formatTime}
        onValueChange={setDragged}
        onValueCommit={(value) => {
          setDragged(null);
          playback.seek(album, value);
        }}
      />
      <span>{formatTime(duration)}</span>
    </div>
  );
}
