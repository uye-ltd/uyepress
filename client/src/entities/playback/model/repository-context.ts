import { createRequiredContext } from '@/shared/lib/react';

import type { AlbumRepository } from './repository';

const { Provider, useValue } = createRequiredContext<AlbumRepository>('AlbumRepositoryContext');

/** Provides the album repository; the application wires the HTTP adapter here. */
export const AlbumRepositoryProvider = Provider;

/** Returns the album repository from the nearest provider. */
export const useAlbumRepository = useValue;
