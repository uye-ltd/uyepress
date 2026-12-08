import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { DossierNotFoundError } from '@/entities/dossier';
import { createHttpDossierRepository } from '@/entities/dossier/api/http-dossier-repository';
import { dossierQueries } from '@/entities/dossier/model/queries';
import { createApiClient } from '@/shared/api';
import { createHandlers, createReviewsDb } from '@/shared/mocks';
import { createTestQueryClient, server } from '@tests/support';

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
