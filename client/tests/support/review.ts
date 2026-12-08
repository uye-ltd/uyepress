import { describe, expect, it } from 'vitest';

import { LINK_SERVICES, LookupInProgressError, ReviewNotFoundError } from '@/entities/review';
import type { Review, ReviewRepository, ReviewSummary, TechPart } from '@/entities/review';

/** Tech part of a new review. */
export function makeTech(overrides: Partial<TechPart> = {}): TechPart {
  return {
    artist: 'Daniel Crommie',
    title: 'Animosity',
    year: null,
    label: null,
    tags: [],
    links: LINK_SERVICES.map((service) => ({ service, url: null, enabled: true })),
    ...overrides,
  };
}

/** A review with sensible defaults. */
export function makeReview(overrides: Partial<Review> = {}): Review {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    artist_query: 'Daniel Crommie',
    album_query: 'Animosity',
    status: 'draft',
    post_mode: 'caption',
    body: null,
    tech: makeTech(),
    tech_auto: null,
    cover_id: null,
    lookup_status: 'done',
    publication: null,
    lookup_error: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function toSummary(review: Review): ReviewSummary {
  return {
    id: review.id,
    artist: review.tech.artist,
    album: review.tech.title,
    status: review.status,
    lookup_status: review.lookup_status,
    cover_id: review.cover_id,
    updated_at: review.updated_at,
  };
}

/** In-memory `ReviewRepository` for tests; starts with `seed`. */
export function createFakeReviewRepository(seed: readonly Review[] = []): ReviewRepository {
  let reviews = [...seed];
  let nextId = 1;
  let clock = Date.parse('2026-01-02T00:00:00.000Z');
  const tick = (): string => new Date((clock += 1000)).toISOString();
  const find = (id: string): Review => {
    const review = reviews.find((candidate) => candidate.id === id);
    if (review === undefined) {
      throw new ReviewNotFoundError(id);
    }
    return review;
  };
  const replace = (next: Review): Review => {
    reviews = reviews.map((review) => (review.id === next.id ? next : review));
    return next;
  };
  return {
    list: (filter = {}) =>
      Promise.resolve(
        reviews
          .filter((review) => filter.status === undefined || review.status === filter.status)
          .filter((review) =>
            `${review.tech.artist} ${review.tech.title}`
              .toLowerCase()
              .includes((filter.q ?? '').toLowerCase()),
          )
          .map(toSummary),
      ),
    get: (id) => Promise.resolve().then(() => find(id)),
    create: ({ artist, album }) => {
      const at = tick();
      const review = makeReview({
        id: `00000000-0000-4000-9000-${String(nextId++).padStart(12, '0')}`,
        artist_query: artist,
        album_query: album,
        tech: makeTech({ artist, title: album }),
        lookup_status: 'pending',
        created_at: at,
        updated_at: at,
      });
      reviews = [review, ...reviews];
      return Promise.resolve(review);
    },
    update: (id, patch) =>
      Promise.resolve().then(() =>
        replace({
          ...find(id),
          ...(patch.body === undefined ? {} : { body: patch.body }),
          ...(patch.tech === undefined ? {} : { tech: patch.tech }),
          ...(patch.post_mode === undefined ? {} : { post_mode: patch.post_mode }),
          ...(patch.cover_id === undefined ? {} : { cover_id: patch.cover_id }),
          updated_at: tick(),
        }),
      ),
    remove: (id) =>
      Promise.resolve().then(() => {
        find(id);
        reviews = reviews.filter((review) => review.id !== id);
      }),
    lookup: (id) =>
      Promise.resolve().then(() => {
        const review = find(id);
        if (review.lookup_status === 'pending' || review.lookup_status === 'running') {
          throw new LookupInProgressError();
        }
        return replace({ ...review, lookup_status: 'pending', lookup_error: null });
      }),
    tagSuggestions: (id) => Promise.resolve().then(() => (find(id), [])),
  };
}

const MISSING_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

/** Behaviour every `ReviewRepository` adapter must share; `create` returns an empty repository. */
export function describeReviewRepositoryContract(
  name: string,
  create: () => ReviewRepository,
): void {
  describe(`${name} satisfies the ReviewRepository contract`, () => {
    it('starts empty', async () => {
      await expect(create().list()).resolves.toEqual([]);
    });

    it('creates a draft with a queued lookup and lists it', async () => {
      const repository = create();
      const review = await repository.create({ artist: 'Lustmord', album: 'Heresy' });

      expect(review).toMatchObject({
        artist_query: 'Lustmord',
        album_query: 'Heresy',
        status: 'draft',
        lookup_status: 'pending',
        body: null,
      });
      expect(review.tech.links.map((slot) => slot.service)).toEqual(LINK_SERVICES);
      await expect(repository.list()).resolves.toMatchObject([
        { id: review.id, artist: 'Lustmord', album: 'Heresy' },
      ]);
    });

    it('filters the list by search words', async () => {
      const repository = create();
      await repository.create({ artist: 'Lustmord', album: 'Heresy' });
      await repository.create({ artist: 'Thomas Köner', album: 'Permafrost' });

      await expect(repository.list({ q: 'perma' })).resolves.toMatchObject([
        { artist: 'Thomas Köner' },
      ]);
      await expect(repository.list({ status: 'published' })).resolves.toEqual([]);
    });

    it('reads and partially updates a review', async () => {
      const repository = create();
      const { id, tech } = await repository.create({ artist: 'Lustmord', album: 'Heresy' });
      const body = {
        type: 'doc' as const,
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Low', marks: [{ type: 'italic' }] }],
          },
        ],
      };

      const updated = await repository.update(id, { body, post_mode: 'text' });

      expect(updated).toMatchObject({ body, post_mode: 'text', tech });
      await expect(repository.get(id)).resolves.toMatchObject({ body, post_mode: 'text' });
    });

    it('removes a review', async () => {
      const repository = create();
      const { id } = await repository.create({ artist: 'Lustmord', album: 'Heresy' });

      await repository.remove(id);

      await expect(repository.list()).resolves.toEqual([]);
    });

    it('refuses a second lookup while one is queued', async () => {
      const repository = create();
      const { id } = await repository.create({ artist: 'Lustmord', album: 'Heresy' });

      await expect(repository.lookup(id)).rejects.toThrow(LookupInProgressError);
    });

    it('throws ReviewNotFoundError for a missing review', async () => {
      const repository = create();

      await expect(repository.get(MISSING_ID)).rejects.toThrow(ReviewNotFoundError);
      await expect(repository.update(MISSING_ID, { post_mode: 'text' })).rejects.toThrow(
        ReviewNotFoundError,
      );
      await expect(repository.remove(MISSING_ID)).rejects.toThrow(ReviewNotFoundError);
      await expect(repository.tagSuggestions(MISSING_ID)).rejects.toThrow(ReviewNotFoundError);
    });
  });
}
