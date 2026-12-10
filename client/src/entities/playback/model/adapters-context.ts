import { createRequiredContext } from '@/shared/lib/react';

import type { PlaybackAdapter } from './playback-adapter';

const { Provider, useValue } =
  createRequiredContext<readonly PlaybackAdapter[]>('PlaybackAdaptersContext');

/** Provides the services that can play in this browser; the application wires them here. */
export const PlaybackAdaptersProvider = Provider;

/** Returns the playback adapters from the nearest provider. */
export const usePlaybackAdapters = useValue;
