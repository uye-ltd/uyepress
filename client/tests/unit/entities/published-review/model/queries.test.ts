import { describe, expect, it } from 'vitest';

import {
  publishedReviewKeys,
  publishedReviewQueries,
} from '@/entities/published-review/model/queries';
import { createTestQueryClient } from '@tests/support';
import {
  createFakePublishedReviewRepository,
  makePublishedReview,
} from '@tests/support/published-review';

const review = makePublishedReview();
const repository = createFakePublishedReviewRepository([review]);

describe('publishedReviewQueries', () => {
  it('shares a list key between equal filters', () => {
    expect(publishedReviewKeys.list({ tags: ['b', 'a'], q: ' x ' })).toEqual(
      publishedReviewKeys.list({ tags: ['a', 'b'], q: 'x', sort: 'newest' }),
    );
  });

  it('reads the list in pages, a review, and its related ones', async () => {
    const queryClient = createTestQueryClient();

    const list = await queryClient.infiniteQuery(publishedReviewQueries.list(repository, {}));
    expect(list.pages[0]?.items.map((item) => item.slug)).toEqual([review.slug]);
    await expect(
      queryClient.query(publishedReviewQueries.detail(repository, review.slug)),
    ).resolves.toMatchObject({ title: 'Herzsprung' });
    await expect(
      queryClient.query(publishedReviewQueries.related(repository, review.slug)),
    ).resolves.toEqual([]);
  });
});
