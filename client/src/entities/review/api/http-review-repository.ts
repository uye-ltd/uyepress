import {
  ApiError,
  apiSchemas,
  getErrorMessage,
  getProblemType,
  isApiError,
  renderPreview,
  reviewsCreate,
  reviewsDelete,
  reviewsList,
  reviewsLookup,
  reviewsPublish,
  reviewsRead,
  reviewsSchedule,
  reviewsTagSuggestions,
  reviewsTestSend,
  reviewsUnschedule,
  reviewsUpdate,
  reviewsUpdatePost,
} from '@/shared/api';
import type { ApiClient, Review as ReviewDto } from '@/shared/api';

import { PublishError } from '../model/publication';
import type { PostProblem, PublishFailure } from '../model/publication';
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
    throw error;
  }
}

const FAILURES: Readonly<Record<string, PublishFailure>> = {
  'telegram-not-configured': 'not_configured',
  'channel-access': 'channel_access',
  'telegram-rate-limited': 'rate_limited',
  'post-not-publishable': 'blocked',
  'telegram-error': 'telegram',
  'telegram-rejected': 'telegram',
  'telegram-unavailable': 'telegram',
};

function postProblems(error: ApiError): PostProblem[] {
  return (error.problem?.errors ?? []).flatMap((item) => {
    const problem = apiSchemas.zPostProblem.safeParse(item);
    return problem.success ? [problem.data] : [];
  });
}

/** Turns API errors of the publishing endpoints into `PublishError`. */
async function mapPublishErrors<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (!(error instanceof ApiError)) {
      throw error;
    }
    const type = getProblemType(error);
    const reason =
      (type === undefined ? undefined : FAILURES[type]) ??
      (error.status === 409 ? 'conflict' : 'other');
    throw new PublishError(reason, getErrorMessage(error), {
      problems: postProblems(error),
      retryAfter: error.retryAfter,
    });
  }
}

function isReviewBody(value: unknown): value is ReviewBody {
  return typeof value === 'object' && value !== null && 'type' in value && value.type === 'doc';
}

function toReview(dto: ReviewDto): Review {
  return { ...dto, body: isReviewBody(dto.body) ? dto.body : null };
}

/** A 409 means a queued lookup only for `lookup`; elsewhere it keeps its own reason. */
async function mapLookupErrors<T>(id: string, request: Promise<T>): Promise<T> {
  try {
    return await mapErrors(id, request);
  } catch (error) {
    if (isApiError(error, 409)) {
      throw new LookupInProgressError();
    }
    throw error;
  }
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
      const { data } = await mapLookupErrors(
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
    render: async (draft) => {
      const { data } = await renderPreview({
        client,
        // The generated body type allows any JSON object for the document.
        body: draft as Parameters<typeof renderPreview>[0]['body'],
        throwOnError: true,
      });
      return data;
    },
    publish: async (id, { channelId, silent }) => {
      const { data } = await mapPublishErrors(
        reviewsPublish({
          client,
          path: { review_id: id },
          body: { channel_id: channelId, silent },
          throwOnError: true,
        }),
      );
      return toReview(data);
    },
    schedule: async (id, { channelId, silent, at }) => {
      const { data } = await mapPublishErrors(
        reviewsSchedule({
          client,
          path: { review_id: id },
          body: { channel_id: channelId, silent, at },
          throwOnError: true,
        }),
      );
      return toReview(data);
    },
    unschedule: async (id) => {
      const { data } = await mapPublishErrors(
        reviewsUnschedule({ client, path: { review_id: id }, throwOnError: true }),
      );
      return toReview(data);
    },
    testSend: async (id, channelId) => {
      const { data } = await mapPublishErrors(
        reviewsTestSend({
          client,
          path: { review_id: id },
          body: { channel_id: channelId },
          throwOnError: true,
        }),
      );
      return data;
    },
    updatePost: async (id) => {
      const { data } = await mapPublishErrors(
        reviewsUpdatePost({ client, path: { review_id: id }, throwOnError: true }),
      );
      return toReview(data);
    },
  };
}
