import { isApiError, publicDossier, publicPartReferences, reviewsDossier } from '@/shared/api';
import type { ApiClient } from '@/shared/api';

import { DossierNotFoundError } from '../model/dossier';
import type { DossierRepository } from '../model/repository';

async function mapNotFound<T>(key: string, request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    throw isApiError(error, 404) ? new DossierNotFoundError(key) : error;
  }
}

/** Dossier repository backed by `/api/v1/reviews/{id}/dossier` and its public subset. */
export function createHttpDossierRepository(client: ApiClient): DossierRepository {
  return {
    get: async (reviewId) => {
      const { data } = await mapNotFound(
        reviewId,
        reviewsDossier({ client, path: { review_id: reviewId }, throwOnError: true }),
      );
      return data;
    },
    getParts: async (slug) => {
      const { data } = await mapNotFound(
        slug,
        publicPartReferences({ client, path: { slug }, throwOnError: true }),
      );
      return data;
    },
    getPublished: async (slug) => {
      const { data } = await mapNotFound(
        slug,
        publicDossier({ client, path: { slug }, throwOnError: true }),
      );
      return data;
    },
  };
}
