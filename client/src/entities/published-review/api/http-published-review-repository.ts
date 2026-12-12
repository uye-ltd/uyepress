import {
  isApiError,
  publicList,
  publicRead,
  publicRelated,
  publicStream,
  publicTracks,
} from '@/shared/api';
import type { ApiClient } from '@/shared/api';

import { normalizeFilter } from '../model/filter';
import { PublishedReviewNotFoundError } from '../model/published-review';
import type { PublishedReviewRepository } from '../model/repository';

/** Reviews read per page of the list. */
const PAGE_SIZE = 48;

async function mapNotFound<T>(slug: string, request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    throw isApiError(error, 404) ? new PublishedReviewNotFoundError(slug) : error;
  }
}

/** Published review repository backed by the anonymous `/api/v1/public` endpoints. */
export function createHttpPublishedReviewRepository(client: ApiClient): PublishedReviewRepository {
  return {
    list: async (filter, cursor = null) => {
      const { q, tags, decade, year, sort } = normalizeFilter(filter);
      const { data } = await publicList({
        client,
        query: {
          sort,
          limit: PAGE_SIZE,
          ...(q === '' ? {} : { q }),
          ...(tags.length === 0 ? {} : { tags: [...tags] }),
          ...(decade === undefined ? {} : { decade }),
          ...(year === undefined ? {} : { year }),
          ...(cursor === null ? {} : { cursor }),
        },
        throwOnError: true,
      });
      return data;
    },
    // An old review ID answers 308 to the slug, which `fetch` follows.
    get: async (slug) => {
      const { data } = await mapNotFound(
        slug,
        publicRead({ client, path: { slug }, throwOnError: true }),
      );
      return data;
    },
    related: async (slug) => {
      const { data } = await mapNotFound(
        slug,
        publicRelated({ client, path: { slug }, throwOnError: true }),
      );
      return data.groups;
    },
    tracks: async (slug, service) => {
      const { data } = await mapNotFound(
        slug,
        publicTracks({ client, path: { slug, service }, throwOnError: true }),
      );
      return data;
    },
    streamUrl: async (slug, service, trackId) => {
      const { data } = await publicStream({
        client,
        path: { slug, service, track_id: trackId },
        throwOnError: true,
      });
      return data.url;
    },
  };
}
