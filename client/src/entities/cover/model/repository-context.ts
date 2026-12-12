import { createRequiredContext } from '@/shared/lib/react';

import type { CoverRepository } from './repository';

const { Provider, useValue } = createRequiredContext<CoverRepository>('CoverRepositoryContext');

/** Provides the cover repository; the application wires the HTTP adapter here. */
export const CoverRepositoryProvider = Provider;

/** Returns the cover repository from the nearest provider. */
export const useCoverRepository = useValue;
