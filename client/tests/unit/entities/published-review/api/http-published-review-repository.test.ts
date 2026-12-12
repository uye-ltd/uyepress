import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { createHttpPublishedReviewRepository } from '@/entities/published-review/api/http-published-review-repository';
import { createApiClient } from '@/shared/api';
import { createAuthDb, createHandlers, createPublishingDb, createReviewsDb } from '@/shared/mocks';
import { server } from '@tests/support';
import {
  createFakePublishedReviewRepository,
  describePublishedReviewRepositoryContract,
  makePublishedReview,
  PUBLISHED_SEED,
} from '@tests/support/published-review';

const db = createReviewsDb({ seed: [...PUBLISHED_SEED, { artist: 'Draft', album: 'Only' }] });

beforeEach(() => {
  db.reset();
  // Readers have no session: public routes answer anyway.
  server.use(...createHandlers(db, '', createPublishingDb(db), createAuthDb({ admin: false })));
});

const createRepository = () =>
  createHttpPublishedReviewRepository(createApiClient({ baseUrl: '' }));

describePublishedReviewRepositoryContract('HTTP repository with mock handlers', createRepository);

describePublishedReviewRepositoryContract('In-memory fake', () =>
  createFakePublishedReviewRepository([
    makePublishedReview(),
    makePublishedReview({
      id: 'p2',
      slug: 'soar-soar',
      artist: 'Soar',
      title: 'Soar',
      year: 2025,
      tags: ['folk'],
      published_at: '2026-11-28T09:00:00Z',
    }),
    makePublishedReview({
      id: 'p3',
      slug: 'gb-kammerton',
      title: 'Kammerton',
      year: 2022,
      tags: ['electronic', 'experimental'],
      published_at: '2026-11-11T09:00:00Z',
    }),
  ]),
);

describe('createHttpPublishedReviewRepository', () => {
  it('leaves drafts out and orders by artist', async () => {
    const all = await createRepository().list({ sort: 'az' });

    expect(all.items.map((item) => item.artist)).toEqual(['GB', 'GB', 'Soar']);
    expect(all.next_cursor).toBeNull();
    expect(all.facets.decades).toEqual([{ value: 2020, count: 3 }]);
  });

  it('sends the decade, year, tags, and cursor', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get('/api/v1/public/reviews', ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json({
          items: [],
          total: 0,
          next_cursor: null,
          facets: { tags: [], decades: [], years: [] },
        });
      }),
    );

    await createRepository().list({ decade: 2020, year: 2022, tags: ['b', 'a'] }, 'c1');

    expect(seen[0]?.get('decade')).toBe('2020');
    expect(seen[0]?.get('year')).toBe('2022');
    expect(seen[0]?.get('cursor')).toBe('c1');
    expect(seen[0]?.getAll('tags')).toEqual(['a', 'b']);
  });

  it('passes through errors other than 404', async () => {
    server.use(
      http.get('/api/v1/public/reviews/:slug', () =>
        HttpResponse.json({ title: 'Boom', status: 500 }, { status: 500 }),
      ),
    );

    await expect(createRepository().get('x')).rejects.toMatchObject({ status: 500 });
  });
});
