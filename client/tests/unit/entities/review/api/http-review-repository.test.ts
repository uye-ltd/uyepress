import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { createHttpReviewRepository } from '@/entities/review/api/http-review-repository';
import { createApiClient } from '@/shared/api';
import { createHandlers, createReviewsDb } from '@/shared/mocks';
import { server } from '@tests/support';
import {
  createFakeReviewRepository,
  describeReviewRepositoryContract,
} from '@tests/support/review';

// Same origin as the test page; happy-dom enforces CORS on mocked cross-origin responses.
const BASE_URL = '';
// Lookups stay queued, so the contract sees `pending` reviews.
const db = createReviewsDb({ lookupDelayMs: 60_000 });

beforeEach(() => {
  db.reset();
  server.use(...createHandlers(db, BASE_URL));
});

const createRepository = () => createHttpReviewRepository(createApiClient({ baseUrl: BASE_URL }));

describeReviewRepositoryContract('HTTP repository with mock handlers', createRepository);
describeReviewRepositoryContract('In-memory fake', () => createFakeReviewRepository());

describe('createHttpReviewRepository', () => {
  it('passes through errors other than 404 and 409', async () => {
    server.use(
      http.get(`${BASE_URL}/api/v1/reviews/:id`, () =>
        HttpResponse.json({ title: 'Service Unavailable', status: 503 }, { status: 503 }),
      ),
    );

    await expect(createRepository().get('r1')).rejects.toMatchObject({
      name: 'ApiError',
      status: 503,
    });
  });

  it('keeps the API error of a conflict outside lookup', async () => {
    server.use(
      http.patch(`${BASE_URL}/api/v1/reviews/:id`, () =>
        HttpResponse.json(
          { title: 'Conflict', status: 409, detail: 'The review is archived' },
          { status: 409 },
        ),
      ),
    );

    await expect(createRepository().update('r1', {})).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
    });
  });

  it('reads tag suggestions once the lookup is done', async () => {
    const repository = createRepository();
    const done = createReviewsDb({
      seed: [{ artist: 'Daniel Crommie', album: 'Animosity', done: true }],
    });
    server.use(...createHandlers(done, BASE_URL));
    const [summary] = await repository.list();

    const suggestions = await repository.tagSuggestions(summary?.id ?? '');

    expect(suggestions[0]).toMatchObject({ hashtag: 'dark_ambient', kind: 'genre' });
    await expect(repository.lookup(summary?.id ?? '')).resolves.toMatchObject({
      lookup_status: 'pending',
    });
  });

  it('treats a stored body that is not a document as empty', async () => {
    server.use(
      http.get(`${BASE_URL}/api/v1/reviews/:id`, () =>
        HttpResponse.json({ ...db.create('A', 'B'), body: { foo: 1 } }),
      ),
    );

    await expect(createRepository().get('x')).resolves.toMatchObject({ body: null });
  });

  it('sends saves on unload as keepalive requests', async () => {
    const sent: [string, boolean | undefined][] = [];
    const client = createApiClient({ baseUrl: BASE_URL });
    client.interceptors.request.use((request, options) => {
      sent.push([request.method, options.keepalive]);
      return request;
    });
    const repository = createHttpReviewRepository(client);
    const { id } = await repository.create({ artist: 'A', album: 'B' });

    await repository.update(id, { post_mode: 'text' }, { keepalive: true });

    expect(sent).toEqual([
      ['POST', undefined],
      ['PATCH', true],
    ]);
  });
});
