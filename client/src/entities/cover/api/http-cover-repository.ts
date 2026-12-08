import { apiSchemas, coversList, coversUpload, isApiError } from '@/shared/api';
import type { ApiClient, Cover as CoverDto } from '@/shared/api';

import { CoverReviewNotFoundError } from '../model/cover';
import type { Cover } from '../model/cover';
import type { CoverRepository } from '../model/repository';

async function mapNotFound<T>(reviewId: string, request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    throw isApiError(error, 404) ? new CoverReviewNotFoundError(reviewId) : error;
  }
}

/** Cover repository backed by the `/api/v1/reviews/{id}/covers` and `/api/v1/covers` endpoints. */
export function createHttpCoverRepository(client: ApiClient): CoverRepository {
  // Server URLs are paths; prefix the API origin when it differs from the page.
  const origin = (client.getConfig().baseUrl ?? '').replace(/\/$/, '');
  const absolute = (path: string): string => `${origin}${path}`;
  const toCover = (dto: CoverDto): Cover => ({
    ...dto,
    image_url: absolute(dto.image_url),
    thumbnail_url: dto.thumbnail_url === null ? null : absolute(dto.thumbnail_url),
  });
  return {
    list: async (reviewId) => {
      const { data } = await mapNotFound(
        reviewId,
        coversList({ client, path: { review_id: reviewId }, throwOnError: true }),
      );
      return data.map(toCover);
    },
    upload: async (reviewId, file) => {
      const { data } = await mapNotFound(
        reviewId,
        coversUpload({
          client,
          path: { review_id: reviewId },
          body: { file },
          throwOnError: true,
          // The generated schema types the binary `file` as a string; validate the path only.
          requestValidator: async (data) =>
            apiSchemas.zCoversUploadPath.parseAsync((data as { path?: unknown }).path),
        }),
      );
      return toCover(data);
    },
    thumbnailUrl: (coverId) => absolute(`/api/v1/covers/${encodeURIComponent(coverId)}/thumbnail`),
  };
}
