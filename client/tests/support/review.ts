import { describe, expect, it } from 'vitest';

import {
  LINK_SERVICES,
  LookupInProgressError,
  PublishError,
  ReviewNotFoundError,
} from '@/entities/review';
import type {
  Publication,
  Review,
  ReviewRepository,
  ReviewSummary,
  TechPart,
} from '@/entities/review';
import { renderPostMock } from '@/shared/mocks';

import { makeCover } from './cover';

/** Tech part of a new review. */
export function makeTech(overrides: Partial<TechPart> = {}): TechPart {
  return {
    artist: 'Daniel Crommie',
    title: 'Animosity',
    year: null,
    label: null,
    tags: [],
    links: LINK_SERVICES.map((service) => ({ service, url: null, enabled: true })),
    extra_links: [],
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
    year: review.tech.year ?? null,
    label: review.tech.label ?? null,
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
    create: ({ artist, album, year, label }) => {
      const at = tick();
      const review = makeReview({
        id: `00000000-0000-4000-9000-${String(nextId++).padStart(12, '0')}`,
        artist_query: artist,
        album_query: album,
        tech: makeTech({ artist, title: album, year: year ?? null, label: label ?? null }),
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
    // Covers of the fake have a public URL, so text posts pass.
    render: (draft) =>
      Promise.resolve(
        renderPostMock(
          draft.body,
          draft.tech,
          draft.post_mode,
          draft.cover_id === null
            ? null
            : makeCover({ id: draft.cover_id, public_url: 'https://example.com/a.jpg' }),
        ),
      ),
    publish: (id, { channelId, silent }) =>
      Promise.resolve().then(() => {
        const review = find(id);
        if (review.status === 'published') {
          throw new PublishError('conflict', 'The review is already published');
        }
        const at = tick();
        return replace({
          ...review,
          status: 'published',
          publication: makePublication({
            channel_id: channelId,
            mode: review.post_mode,
            silent,
            message_id: 7,
            message_url: 'https://t.me/uyepress/7',
            published_at: at,
          }),
        });
      }),
    schedule: (id, { channelId, silent, at }) =>
      Promise.resolve().then(() =>
        replace({
          ...find(id),
          status: 'scheduled',
          publication: makePublication({ channel_id: channelId, silent, scheduled_at: at }),
        }),
      ),
    unschedule: (id) =>
      Promise.resolve().then(() => {
        const review = find(id);
        if (review.status !== 'scheduled' && review.status !== 'missed') {
          throw new PublishError('conflict', 'The review is not scheduled');
        }
        return replace({ ...review, status: 'draft', publication: null });
      }),
    testSend: (id, channelId) =>
      Promise.resolve().then(() => {
        find(id);
        return makePublication({
          kind: 'test',
          channel_id: channelId,
          message_id: 8,
          message_url: 'https://t.me/uyepress_test/8',
          published_at: tick(),
        });
      }),
    updatePost: (id) =>
      Promise.resolve().then(() => {
        const review = find(id);
        if (review.status !== 'published' || review.publication === null) {
          throw new PublishError('conflict', 'The review is not published');
        }
        return replace({ ...review, publication: { ...review.publication, edited_at: tick() } });
      }),
  };
}

/** A channel publication with sensible defaults. */
export function makePublication(overrides: Partial<Publication> = {}): Publication {
  return {
    id: 'publication-1',
    kind: 'channel',
    mode: 'caption',
    channel_id: 'channel-1',
    channel_title: 'Uye',
    chat_id: '@uyepress',
    silent: false,
    message_id: null,
    message_url: null,
    scheduled_at: null,
    published_at: null,
    edited_at: null,
    error: null,
    ...overrides,
  } as Publication;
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

    it('prefills the tech part with the year and label it was created with', async () => {
      const repository = create();
      const review = await repository.create({
        artist: 'Lustmord',
        album: 'Heresy',
        year: 1990,
        label: 'Soleilmoon',
      });

      expect(review.tech).toMatchObject({ year: 1990, label: 'Soleilmoon' });
      await expect(repository.get(review.id)).resolves.toMatchObject({
        tech: { year: 1990, label: 'Soleilmoon' },
      });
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

    it('renders a draft with the tech part and its problems', async () => {
      const post = await create().render({
        body: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Low 🎧' }] }],
        },
        tech: makeTech({ artist: 'Lustmord', title: 'Heresy', year: 1990 }),
        post_mode: 'caption',
        cover_id: null,
      });

      expect(post).toMatchObject({
        text: 'Low 🎧\n\nLustmord\nHeresy, 1990',
        length: 29,
        limit: 1024,
        entities: [{ type: 'code', offset: 8, length: 21 }],
        problems: [{ code: 'no_cover' }],
      });
    });

    it('refuses to unschedule a draft', async () => {
      const repository = create();
      const { id } = await repository.create({ artist: 'Lustmord', album: 'Heresy' });

      await expect(repository.unschedule(id)).rejects.toMatchObject({
        name: 'PublishError',
        reason: 'conflict',
      });
    });
  });
}
