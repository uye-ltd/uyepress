import { createRequiredContext } from '@/shared/lib/react';

import type { PublishedReviewRepository } from './repository';

const { Provider, useValue } = createRequiredContext<PublishedReviewRepository>(
  'PublishedReviewRepositoryContext',
);

/** Provides the published review repository; the application wires the adapter here. */
export const PublishedReviewRepositoryProvider = Provider;

/** Returns the published review repository from the nearest provider. */
export const usePublishedReviewRepository = useValue;
