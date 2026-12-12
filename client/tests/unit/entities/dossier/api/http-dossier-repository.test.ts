import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { DossierNotFoundError } from '@/entities/dossier';
import { createHttpDossierRepository } from '@/entities/dossier/api/http-dossier-repository';
import { dossierQueries } from '@/entities/dossier/model/queries';
import { createApiClient } from '@/shared/api';
import { createHandlers, createReviewsDb } from '@/shared/mocks';
import { createTestQueryClient, server } from '@tests/support';
import { PUBLISHED_SEED } from '@tests/support/published-review';

const repository = createHttpDossierRepository(createApiClient({ baseUrl: '' }));

describe('createHttpDossierRepository', () => {
  it('reads the dossier of a looked-up review', async () => {
    const db = createReviewsDb({
      seed: [{ artist: 'Daniel Crommie', album: 'Animosity', done: true }],
    });
    server.use(...createHandlers(db));
    const [review] = db.list();

    const dossier = await createTestQueryClient().query(
      dossierQueries.detail(repository, review?.id ?? ''),
    );

    expect(dossier.identity).toMatchObject({ title: { value: 'Animosity' } });
  });

  it('throws DossierNotFoundError before the lookup completes', async () => {
    const db = createReviewsDb({ lookupDelayMs: 60_000 });
    server.use(...createHandlers(db));
    const review = db.create('A', 'B');

    await expect(repository.get(review.id)).rejects.toThrow(DossierNotFoundError);
  });

  it('passes through other errors', async () => {
    server.use(
      http.get('/api/v1/reviews/:id/dossier', () =>
        HttpResponse.json({ title: 'Boom', status: 500 }, { status: 500 }),
      ),
    );

    await expect(repository.get('r1')).rejects.toMatchObject({ status: 500 });
  });
});

describe('createHttpDossierRepository: published', () => {
  it('reads the public dossier of a published review without errors or IDs', async () => {
    const db = createReviewsDb({ seed: PUBLISHED_SEED });
    server.use(...createHandlers(db));

    const dossier = await createTestQueryClient().query(
      dossierQueries.published(repository, 'gb-herzsprung'),
    );

    expect(dossier.identity).toMatchObject({ title: { value: 'Herzsprung' }, external_ids: [] });
    expect(dossier).not.toHaveProperty('errors');
  });

  it('throws DossierNotFoundError for a review that is not published', async () => {
    server.use(...createHandlers(createReviewsDb()));

    await expect(repository.getPublished('nothing')).rejects.toThrow(DossierNotFoundError);
  });
});
