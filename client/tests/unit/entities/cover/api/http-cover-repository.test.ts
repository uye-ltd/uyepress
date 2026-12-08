import { describe, expect, it } from 'vitest';

import { CoverReviewNotFoundError } from '@/entities/cover';
import { createHttpCoverRepository } from '@/entities/cover/api/http-cover-repository';
import { coverQueries } from '@/entities/cover/model/queries';
import { createApiClient } from '@/shared/api';
import { createHandlers, createReviewsDb } from '@/shared/mocks';
import { createTestQueryClient, server } from '@tests/support';

describe('createHttpCoverRepository', () => {
  it('lists and uploads covers with URLs on the API origin', async () => {
    const origin = window.location.origin;
    const db = createReviewsDb({
      seed: [{ artist: 'Daniel Crommie', album: 'Animosity', done: true }],
    });
    server.use(...createHandlers(db, origin));
    const repository = createHttpCoverRepository(createApiClient({ baseUrl: `${origin}/` }));
    const [review] = db.list();
    const reviewId = review?.id ?? '';

    const covers = await createTestQueryClient().query(coverQueries.list(repository, reviewId));
    const uploaded = await repository.upload(
      reviewId,
      new File(['x'], 'a.png', { type: 'image/png' }),
    );

    expect(covers).toHaveLength(2);
    expect(covers[0]?.thumbnail_url).toMatch(new RegExp(`^${origin}/api/v1/covers/.+/thumbnail$`));
    expect(uploaded).toMatchObject({
      origin: 'upload',
      image_url: `${origin}/api/v1/covers/${uploaded.id}/image`,
    });
    expect(repository.thumbnailUrl('c 1')).toBe(`${origin}/api/v1/covers/c%201/thumbnail`);
    const image = await fetch(uploaded.image_url);
    expect(image.headers.get('Content-Type')).toBe('image/svg+xml');
  });

  it('throws CoverReviewNotFoundError for a missing review', async () => {
    server.use(...createHandlers(createReviewsDb()));
    const repository = createHttpCoverRepository(createApiClient({ baseUrl: '' }));

    await expect(repository.list('missing')).rejects.toThrow(CoverReviewNotFoundError);
    await expect(
      repository.upload('missing', new File(['x'], 'a.png', { type: 'image/png' })),
    ).rejects.toThrow(CoverReviewNotFoundError);
  });
});
