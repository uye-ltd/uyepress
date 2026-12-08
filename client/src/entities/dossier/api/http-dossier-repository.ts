import { isApiError, reviewsDossier } from '@/shared/api';
import type { ApiClient } from '@/shared/api';

import { DossierNotFoundError } from '../model/dossier';
import type { DossierRepository } from '../model/repository';

/** Dossier repository backed by `/api/v1/reviews/{id}/dossier`. */
export function createHttpDossierRepository(client: ApiClient): DossierRepository {
  return {
    get: async (reviewId) => {
      try {
        const { data } = await reviewsDossier({
          client,
          path: { review_id: reviewId },
          throwOnError: true,
        });
        return data;
      } catch (error) {
        throw isApiError(error, 404) ? new DossierNotFoundError(reviewId) : error;
      }
    },
  };
}
