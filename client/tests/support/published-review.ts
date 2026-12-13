import { describe, expect, it } from 'vitest';

import { PublishedReviewNotFoundError } from '@/entities/published-review';
import type {
  PublishedReview,
  PublishedReviewCard,
  PublishedReviewRepository,
} from '@/entities/published-review';
import type { SeedReview } from '@/shared/mocks';

import { makeAlbum } from './album';

/** A published review with sensible defaults. */
export function makePublishedReview(overrides: Partial<PublishedReview> = {}): PublishedReview {
  const slug = overrides.slug ?? 'gb-herzsprung';
  return {
    id: '00000000-0000-4000-8000-0000000000a1',
    slug,
    path: `/reviews/${slug}`,
    artist: 'GB',
    title: 'Herzsprung',
    year: 2026,
    label: 'AD 93',
    tags: ['electronic', 'rock'],
    cover: {
      id: 'c1',
      width: 1200,
      height: 1200,
      has_thumbnail: true,
      image_url: '/api/v1/public/covers/c1/image',
      thumbnail_url: '/api/v1/public/covers/c1/thumbnail',
    },
    published_at: '2026-12-10T09:00:00Z',
    status: 'published',
    vk_url: null,
    channel_title: 'uyebar radio',
    telegram_url: 'https://t.me/uyebar/101',
    body: { text: 'A cold record.', entities: [{ type: 'bold', offset: 2, length: 4 }] },
    posts: [],
    links: [{ name: 'bandcamp', url: 'https://gb.bandcamp.com/album/herzsprung' }],
    albums: [{ service: 'bandcamp', url: 'https://danielcrommie.bandcamp.com/album/animosity' }],
    ...overrides,
  };
}

/** The list card of a published review. */
export function toCard(review: PublishedReview): PublishedReviewCard {
  return {
    id: review.id,
    slug: review.slug,
    path: review.path,
    artist: review.artist,
    title: review.title,
    year: review.year,
    label: review.label,
    tags: review.tags,
    cover: review.cover,
    published_at: review.published_at,
    status: review.status,
    vk_url: review.vk_url,
    channel_title: review.channel_title,
    telegram_url: review.telegram_url,
  };
}

/** Published reviews for the mock storage, newest first: two of GB on AD 93 and one of Soar. */
export const PUBLISHED_SEED: readonly SeedReview[] = [
  {
    artist: 'GB',
    album: 'Herzsprung',
    published: {
      at: '2026-12-10T09:00:00Z',
      year: 2026,
      label: 'AD 93',
      tags: ['electronic', 'rock'],
      body: ['A cold record.'],
    },
  },
  {
    artist: 'Soar',
    album: 'Soar',
    published: { at: '2026-11-28T09:00:00Z', year: 2025, label: 'Efficient Space', tags: ['folk'] },
  },
  {
    artist: 'GB',
    album: 'Kammerton',
    published: {
      at: '2026-11-11T09:00:00Z',
      year: 2022,
      label: 'AD 93',
      tags: ['electronic', 'experimental'],
    },
  },
];

/** In-memory `PublishedReviewRepository`: `reviews` newest first, filtered by tags, year, and words. */
export function createFakePublishedReviewRepository(
  reviews: readonly PublishedReview[] = [],
): PublishedReviewRepository {
  const find = (slug: string): PublishedReview => {
    const review = reviews.find((item) => item.slug === slug || item.id === slug);
    if (review === undefined) {
      throw new PublishedReviewNotFoundError(slug);
    }
    return review;
  };
  return {
    list: (filter) =>
      Promise.resolve().then(() => {
        const words = (filter.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
        const items = reviews
          .filter((review) => (filter.tags ?? []).every((tag) => review.tags.includes(tag)))
          .filter((review) => filter.year === undefined || review.year === filter.year)
          .filter((review) =>
            words.every((word) => `${review.artist} ${review.title}`.toLowerCase().includes(word)),
          )
          .sort((a, b) => {
            if (a.published_at === null) return 1;
            if (b.published_at === null) return -1;
            return b.published_at.localeCompare(a.published_at);
          });
        const tags = new Map<string, number>();
        items
          .flatMap((item) => item.tags)
          .forEach((tag) => tags.set(tag, (tags.get(tag) ?? 0) + 1));
        const years = items.flatMap((item) => (item.year === null ? [] : [item.year]));
        return {
          items: items.map(toCard),
          total: items.length,
          next_cursor: null,
          facets: {
            tags: [...tags].map(([tag, count]) => ({ tag, count })),
            decades: [...new Set(years.map((year) => year - (year % 10)))].map((value) => ({
              value,
              count: years.filter((year) => year - (year % 10) === value).length,
            })),
            years: [...new Set(years)].map((value) => ({
              value,
              count: years.filter((year) => year === value).length,
            })),
          },
        };
      }),
    get: (slug) => Promise.resolve().then(() => find(slug)),
    related: (slug) =>
      Promise.resolve().then(() => {
        const review = find(slug);
        const same = reviews.filter(
          (other) => other.id !== review.id && other.artist === review.artist,
        );
        return same.length === 0 ? [] : [{ kind: 'artist' as const, reviews: same.map(toCard) }];
      }),
    tracks: (slug, service) =>
      Promise.resolve().then(() => {
        const album = find(slug).albums.find((item) => item.service === service);
        if (album === undefined) {
          throw new PublishedReviewNotFoundError(slug);
        }
        return makeAlbum(service, {
          url: album.url,
          tracks: makeAlbum('bandcamp').tracks.map((track, index) => ({
            ...track,
            id: String(index + 1),
          })),
        });
      }),
    streamUrl: (slug, _service, trackId) =>
      Promise.resolve().then(() => {
        find(slug);
        return `data:audio/wav;base64,${trackId}`;
      }),
  };
}

/** Behavior every `PublishedReviewRepository` shares; `create` must serve `PUBLISHED_SEED`. */
export function describePublishedReviewRepositoryContract(
  name: string,
  create: () => PublishedReviewRepository,
): void {
  describe(`${name} satisfies the PublishedReviewRepository contract`, () => {
    it('lists published reviews newest first with their count and facets', async () => {
      const page = await create().list({});

      expect(page.items.map((item) => item.title)).toEqual(['Herzsprung', 'Soar', 'Kammerton']);
      expect(page.total).toBe(3);
      expect(page.facets.tags).toContainEqual({ tag: 'electronic', count: 2 });
    });

    it('filters by every tag, year, and words', async () => {
      const repository = create();

      const tagged = await repository.list({ tags: ['electronic', 'experimental'] });
      expect(tagged.items.map((item) => item.title)).toEqual(['Kammerton']);
      const dated = await repository.list({ year: 2025 });
      expect(dated.items.map((item) => item.title)).toEqual(['Soar']);
      const searched = await repository.list({ q: 'gb herz' });
      expect(searched.items.map((item) => item.title)).toEqual(['Herzsprung']);
    });

    it('reads a review by slug and by ID with its text, links, and albums', async () => {
      const repository = create();
      const { items } = await repository.list({});
      const first = items[0];

      const review = await repository.get(first?.slug ?? '');
      expect(review).toMatchObject({ slug: first?.slug, artist: 'GB', title: 'Herzsprung' });
      expect(review.body.text).toContain('A cold record.');
      expect(review.albums.length).toBeGreaterThan(0);
      await expect(repository.get(first?.id ?? '')).resolves.toMatchObject({ slug: first?.slug });
    });

    it('raises PublishedReviewNotFoundError for an unknown slug', async () => {
      await expect(create().get('no-such-review')).rejects.toBeInstanceOf(
        PublishedReviewNotFoundError,
      );
      await expect(create().related('no-such-review')).rejects.toBeInstanceOf(
        PublishedReviewNotFoundError,
      );
    });

    it('relates reviews of the same artist', async () => {
      const repository = create();
      const { items } = await repository.list({});

      const groups = await repository.related(items[0]?.slug ?? '');
      expect(groups[0]?.kind).toBe('artist');
      expect(groups[0]?.reviews.map((review) => review.title)).toEqual(['Kammerton']);
    });

    it('lists the album tracks and their streams', async () => {
      const repository = create();
      const { items } = await repository.list({});
      const review = await repository.get(items[0]?.slug ?? '');
      const album = review.albums.find((item) => item.service === 'bandcamp');

      const tracks = await repository.tracks(review.slug, 'bandcamp');
      expect(tracks).toMatchObject({ service: 'bandcamp', url: album?.url });
      await expect(repository.streamUrl(review.slug, 'bandcamp', '1')).resolves.toMatch(/^data:/);
    });
  });
}
