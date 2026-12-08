import { createRequiredContext } from '@/shared/lib/react';

import type { DossierRepository } from './repository';

const { Provider, useValue } = createRequiredContext<DossierRepository>('DossierRepositoryContext');

/** Provides the dossier repository; the application wires the HTTP adapter here. */
export const DossierRepositoryProvider = Provider;

/** Returns the dossier repository from the nearest provider. */
export const useDossierRepository = useValue;
