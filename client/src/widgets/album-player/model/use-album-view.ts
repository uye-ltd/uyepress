import {
  firstPlayable,
  nearestPlayable,
  usePlaybackState,
  useSignInState,
} from '@/entities/playback';
import type { Album, AlbumTrack } from '@/entities/playback';

import { useAlbumPlayer } from './player-context';

/** Commands of the transport buttons; the ones that are not possible are undefined. */
export interface TransportCommands {
  readonly onToggle?: (() => void) | undefined;
  readonly onPrevious?: (() => void) | undefined;
  readonly onNext?: (() => void) | undefined;
}

/** What the player shows about an album, apart from the position. */
export interface AlbumView {
  /** The current track, or the one that would play first; undefined when nothing can play. */
  readonly track: AlbumTrack | undefined;
  /** Whether the track plays or is about to. */
  readonly playing: boolean;
  /** Why playback stopped, or null. */
  readonly error: unknown;
  readonly commands: TransportCommands;
  readonly onPlay: ((trackId: string) => void) | undefined;
}

const NOTHING: AlbumView = {
  track: undefined,
  playing: false,
  error: null,
  commands: {},
  onPlay: undefined,
};

/** Returns `album` if the user is signed in to its service. */
function useAccessible(album: Album | undefined): Album | undefined {
  const { playback } = useAlbumPlayer();
  const { status } = useSignInState(album && playback.signIn(album.service));
  return status === 'signed-in' ? album : undefined;
}

/** Reads the playback state of `shown`, if it has loaded and may play; renders when the track or the status changes. */
export function useAlbumView(shown: Album | undefined): AlbumView {
  const { playback } = useAlbumPlayer();
  const album = useAccessible(shown);
  const loadedId = usePlaybackState(playback, (state) =>
    state.album !== null && state.album.url === album?.url ? state.trackId : null,
  );
  // The playing track as the playback knows it: a refreshed album may no longer list it.
  const playing = usePlaybackState(playback, (state) =>
    state.album !== null && state.album.url === album?.url
      ? state.album.tracks.find((track) => track.id === state.trackId)
      : undefined,
  );
  const status = usePlaybackState(playback, (state) => state.status);
  const error = usePlaybackState(playback, (state) => state.error);
  if (album === undefined) {
    return NOTHING;
  }
  const loaded = album.tracks.find((track) => track.id === loadedId) ?? playing;
  const track = loaded ?? firstPlayable(album);
  if (track === undefined) {
    return NOTHING;
  }
  const skip = (direction: 1 | -1): (() => void) | undefined =>
    nearestPlayable(album, track, direction) === undefined
      ? undefined
      : () => {
          playback.skip(album, direction);
        };
  return {
    track,
    playing: loaded !== undefined && (status === 'playing' || status === 'starting'),
    error: loaded === undefined ? null : error,
    commands: {
      onToggle: () => {
        playback.toggle(album);
      },
      onPrevious: skip(-1),
      onNext: skip(1),
    },
    onPlay: (trackId) => {
      playback.play(album, trackId);
    },
  };
}
