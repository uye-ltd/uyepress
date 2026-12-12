import type { AlbumPlayback, AlbumService } from '@/entities/playback';
import { createRequiredContext } from '@/shared/lib/react';

import type { AlbumLinks } from './album-links';

/** The player of the open review. */
export interface AlbumPlayerValue {
  readonly playback: AlbumPlayback;
  /** Null until the review loads. */
  readonly links: AlbumLinks | null;
  /** The service on view, or null without any link. */
  readonly service: AlbumService | null;
  /** Whether the album is a compilation, whose tracks have different artists. */
  readonly compilation: boolean;
  /** Shows another service and stops what plays. */
  readonly selectService: (service: AlbumService) => void;
  /** Whether the track list can be read again from the service. */
  readonly refreshable: boolean;
  /** Runs before the page leaves to sign in; false keeps the page, such as with unsaved edits. */
  readonly beforeSignIn: () => Promise<boolean>;
}

const { Provider, useValue } = createRequiredContext<AlbumPlayerValue>('AlbumPlayerContext');

/** Holds the player above the views that come and go. */
export const AlbumPlayerContextProvider = Provider;

/** Returns the player from the nearest provider. */
export const useAlbumPlayer = useValue;
