import {
  isApiError,
  reviewsCreate,
  reviewsDelete,
  reviewsList,
  reviewsLookup,
  reviewsRead,
  reviewsTagSuggestions,
  reviewsUpdate,
} from '@/shared/api';
import type { ApiClient, Review as ReviewDto } from '@/shared/api';

import type { ReviewRepository } from '../model/repository';
import { LookupInProgressError, ReviewNotFoundError } from '../model/review';
import type { Review, ReviewBody } from '../model/review';

async function mapErrors<T>(id: string, request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (isApiError(error, 404)) {
      throw new ReviewNotFoundError(id);
    }
    if (isApiError(error, 409)) {
      throw new LookupInProgressError();
    }
    throw error;
  }
}

function isReviewBody(value: unknown): value is ReviewBody {
  return typeof value === 'object' && value !== null && 'type' in value && value.type === 'doc';
}

function toReview(dto: ReviewDto): Review {
  return { ...dto, body: isReviewBody(dto.body) ? dto.body : null };
}

/** Review repository backed by the `/api/v1/reviews` endpoints. */
export function createHttpReviewRepository(client: ApiClient): ReviewRepository {
  return {
    list: async (filter = {}) => {
      const query = {
        ...(filter.status === undefined ? {} : { status: filter.status }),
        ...(filter.q === undefined || filter.q.trim() === '' ? {} : { q: filter.q.trim() }),
      };
      const { data } = await reviewsList({ client, query, throwOnError: true });
      return data;
    },
    get: async (id) => {
      const { data } = await mapErrors(
        id,
        reviewsRead({ client, path: { review_id: id }, throwOnError: true }),
      );
      return toReview(data);
    },
    create: async (input) => {
      const { data } = await reviewsCreate({ client, body: input, throwOnError: true });
      return toReview(data);
    },
    update: async (id, patch, options = {}) => {
      const { data } = await mapErrors(
        id,
        reviewsUpdate({
          client,
          path: { review_id: id },
          // The generated body type allows any JSON object for the document.
          body: patch as Parameters<typeof reviewsUpdate>[0]['body'],
          throwOnError: true,
          ...(options.keepalive === true ? { keepalive: true } : {}),
        }),
      );
      return toReview(data);
    },
    remove: async (id) => {
      await mapErrors(id, reviewsDelete({ client, path: { review_id: id }, throwOnError: true }));
    },
    lookup: async (id) => {
      const { data } = await mapErrors(
        id,
        reviewsLookup({ client, path: { review_id: id }, throwOnError: true }),
      );
      return toReview(data);
    },
    tagSuggestions: async (id) => {
      const { data } = await mapErrors(
        id,
        reviewsTagSuggestions({ client, path: { review_id: id }, throwOnError: true }),
      );
      return data;
    },
  };
}
