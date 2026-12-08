import { createRequiredContext } from '@/shared/lib/react';

import type { ReviewRepository } from './repository';

const { Provider, useValue } = createRequiredContext<ReviewRepository>('ReviewRepositoryContext');

/** Provides the review repository; the application wires the HTTP adapter here. */
export const ReviewRepositoryProvider = Provider;

/** Returns the review repository from the nearest provider. */
export const useReviewRepository = useValue;
