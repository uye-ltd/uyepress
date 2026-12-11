import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { albumQueries, useAlbumRepository } from '@/entities/playback';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Skeleton } from '@/shared/ui';

import { useAlbumPlayer } from '../model/player-context';
import { useAlbumView } from '../model/use-album-view';

import { PlayerBar } from './player-bar';
import { PlayerHead } from './player-head';
import type { ServicePickerProps } from './service-picker';
import { SwitchButton } from './switch-button';
import { TrackList } from './track-list';

export interface AlbumContentProps extends ServicePickerProps {
  readonly url: string;
  /** Selects the other service with a button that disappears. */
  readonly onSwitch: ServicePickerProps['onSelect'];
}

/** Loads the album at `url` and shows its controls and tracks. */
export function AlbumContent({ url, onSwitch, ...picker }: AlbumContentProps): ReactNode {
  const { compilation } = useAlbumPlayer();
  const query = useQuery(albumQueries.tracks(useAlbumRepository(), url));
  const { track, playing, error, commands, onPlay } = useAlbumView(query.data);
  const switchButton = (
    <SwitchButton service={picker.service} services={picker.services} onSwitch={onSwitch} />
  );
  return (
    <>
      {/* Stays mounted while another album loads, so that its buttons keep the focus. */}
      <PlayerBar {...picker} {...commands} playing={playing} />
      {query.isPending && <Skeleton label="Loading the tracks" lines={6} />}
      {query.isLoadingError && (
        <>
          <ErrorState
            title="Could not load the tracks"
            message={getErrorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
          {switchButton}
        </>
      )}
      {query.data !== undefined && (
        <>
          <PlayerHead album={query.data} track={track} error={error} action={switchButton} />
          <TrackList
            key={url}
            tracks={query.data.tracks}
            currentId={track?.id}
            playing={playing}
            showArtists={compilation}
            onPlay={onPlay}
          />
        </>
      )}
    </>
  );
}
