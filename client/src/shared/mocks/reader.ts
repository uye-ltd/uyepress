import type {
  AlbumSource,
  Cover,
  Dossier,
  PublicDossier,
  PublicLink,
  PublicPartReference,
  PublicReview,
  PublicReviewCard,
  PublicReviewPage,
  RelatedGroup,
  Review,
  TagFacet,
  YearFacet,
} from '@/shared/api';

import { createDossierFixture } from './dossier-fixture';
import { renderBodyMock } from './render-post';
import type { ReviewsDb } from './reviews-db';

// A mock of the server's `ReaderService`: the anonymous view of published reviews.

const SORTS = ['newest', 'year', 'az'] as const;
type Sort = (typeof SORTS)[number];
const RELATED_LIMIT = 6;
const RELATED_SHARED_MIN = 3;
const ALBUM_SERVICES: readonly AlbumSource[] = ['spotify', 'bandcamp'];

/** Query of the public list, as the handlers read it from the URL. */
export interface ReaderQuery {
  readonly q?: string | null;
  readonly tags?: readonly string[];
  readonly decade?: number | null;
  readonly year?: number | null;
  readonly sort?: string | null;
  readonly cursor?: string | null;
  readonly limit?: number | null;
}

/** Published reviews of the mock storage, as anonymous readers see them. */
export interface Reader {
  /** A page of the list, or `invalid-cursor`. */
  list(query: ReaderQuery): PublicReviewPage | 'invalid-cursor';
  /** A review by slug or, like an old link, by ID. */
  read(slugOrId: string): PublicReview | undefined;
  related(slug: string): RelatedGroup[] | undefined;
  dossier(slug: string): PublicDossier | undefined;
  partReferences(slug: string): PublicPartReference[] | undefined;
  /** The album link of a review on `service`, if it has one. */
  albumUrl(slug: string, service: AlbumSource): string | undefined;
  /** Whether a published review has selected the cover. */
  hasCover(coverId: string): boolean;
}

const decadeOf = (year: number): number => Math.floor(year / 10) * 10;

const tagKey = (tag: string): string => tag.replace(/^#/, '').toLowerCase();

const given = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined;

function compare(sort: Sort): (a: PublicReviewCard, b: PublicReviewCard) => number {
  const newest = (a: PublicReviewCard, b: PublicReviewCard): number => {
    if (a.published_at === null) return 1;
    if (b.published_at === null) return -1;
    return b.published_at.localeCompare(a.published_at);
  };
  if (sort === 'year') {
    return (a, b) => (b.year ?? -1) - (a.year ?? -1) || newest(a, b);
  }
  if (sort === 'az') {
    return (a, b) =>
      a.artist.localeCompare(b.artist, 'en', { sensitivity: 'base' }) ||
      a.title.localeCompare(b.title, 'en', { sensitivity: 'base' });
  }
  return newest;
}

function countYears(items: readonly PublicReviewCard[], key: (year: number) => number) {
  const counts = new Map<number, number>();
  for (const { year } of items) {
    if (year !== null) {
      counts.set(key(year), (counts.get(key(year)) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([value, count]): YearFacet => ({ value, count }))
    .sort((a, b) => b.value - a.value);
}

function countTags(items: readonly PublicReviewCard[]): TagFacet[] {
  const counts = new Map<string, number>();
  items.flatMap((item) => item.tags).forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1));
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

function publicCover(cover: Cover | undefined): PublicReviewCard['cover'] {
  if (cover === undefined) {
    return null;
  }
  const url = `/api/v1/public/covers/${cover.id}`;
  return {
    id: cover.id,
    width: cover.width,
    height: cover.height,
    has_thumbnail: cover.has_thumbnail,
    image_url: `${url}/image`,
    thumbnail_url: cover.has_thumbnail ? `${url}/thumbnail` : null,
  };
}

function publicLinks(review: Review): PublicLink[] {
  return [
    ...review.tech.links.map((slot) => ({ name: slot.service, url: slot.url, on: slot.enabled })),
    ...(review.tech.extra_links ?? []).map((link) => ({ ...link, on: link.enabled })),
  ]
    .filter((link) => link.on !== false && given(link.url) && link.url !== '')
    .map(({ name, url }) => ({ name, url: url ?? '' }));
}

function publicDossier(dossier: Dossier): PublicDossier {
  const { identity } = dossier;
  return {
    generated_at: dossier.generated_at,
    identity:
      identity.kind === 'artist' || identity.kind === 'label'
        ? { ...identity, external_ids: [] }
        : { ...identity, external_ids: [], discrepancies: [] },
    artwork: dossier.artwork,
    credits: dossier.credits,
    links: dossier.links,
    relations: dossier.relations,
    review_links: dossier.review_links,
    tags: dossier.tags,
    texts: dossier.texts,
  };
}

function recordOf(review: Review) {
  const { tech } = review;
  return {
    artist: tech.artist.trim() || review.artist_query,
    title: tech.title.trim() || review.album_query,
    year: tech.year ?? null,
    label: tech.label ?? null,
    tags: tech.tags ?? [],
  };
}

function postOf({ publication }: Review) {
  return {
    published_at: publication?.published_at ?? '',
    channel_title: publication?.channel_title ?? null,
    telegram_url: publication?.message_url ?? null,
  };
}

function albumUrlOf(review: Review, service: AlbumSource): string | undefined {
  if ((review.archive?.parts?.length ?? 0) > 1) return undefined;
  return review.tech.links.find((slot) => slot.service === service)?.url ?? undefined;
}

/** A filter of the list on one field; facets drop the filters of their own field. */
function matcher(query: ReaderQuery) {
  const words = (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const tags = (query.tags ?? []).map(tagKey);
  return {
    text: (item: PublicReviewCard): boolean =>
      words.every((word) =>
        `${item.artist} ${item.title} ${item.label ?? ''}`.toLowerCase().includes(word),
      ) && tags.every((tag) => item.tags.map(tagKey).includes(tag)),
    decade: (item: PublicReviewCard): boolean =>
      !given(query.decade) || (item.year !== null && decadeOf(item.year) === query.decade),
    year: (item: PublicReviewCard): boolean => !given(query.year) || item.year === query.year,
  };
}

function page(listed: PublicReviewCard[], query: ReaderQuery, offset: number) {
  const sort: Sort = SORTS.find((item) => item === query.sort) ?? 'newest';
  const limit = query.limit ?? 24;
  const sorted = [...listed].sort(compare(sort));
  return {
    items: sorted.slice(offset, offset + limit),
    total: sorted.length,
    next_cursor: offset + limit < sorted.length ? String(offset + limit) : null,
  };
}

function archivePublishedAt(review: Review): string | null {
  return review.status === 'archive'
    ? (review.archive?.published_at ?? null)
    : postOf(review).published_at;
}

/** Creates the reader over `db`; only published reviews with a slug are visible. */
export function createReader(db: ReviewsDb): Reader {
  const published = (): Review[] =>
    db
      .all()
      .filter(
        (review) =>
          (review.status === 'published' || review.status === 'archive') && given(review.slug),
      );

  const card = (review: Review): PublicReviewCard => ({
    ...recordOf(review),
    ...postOf(review),
    published_at: archivePublishedAt(review),
    id: review.id,
    slug: review.slug ?? '',
    path: `/reviews/${review.slug ?? ''}`,
    status: review.status === 'archive' ? 'archive' : 'published',
    vk_url: review.archive?.vk_url ?? null,
    cover: publicCover(review.cover_id === null ? undefined : db.findCover(review.cover_id)),
  });

  const find = (slugOrId: string): Review | undefined =>
    published().find((review) => review.slug === slugOrId || review.id === slugOrId);

  const related = (review: Review): RelatedGroup[] => {
    const self = card(review);
    const used = new Set([self.id]);
    const others = published().map(card).sort(compare('newest'));
    const shared = (other: PublicReviewCard): number =>
      self.tags.filter((tag) => other.tags.includes(tag)).length;
    const pick = (match: (other: PublicReviewCard) => boolean): PublicReviewCard[] => {
      const found = others.filter((other) => !used.has(other.id) && match(other));
      const picked = found.slice(0, RELATED_LIMIT);
      picked.forEach((other) => used.add(other.id));
      return picked;
    };
    const groups: RelatedGroup[] = [
      { kind: 'artist', reviews: pick((other) => other.artist === self.artist) },
      { kind: 'label', reviews: pick((other) => given(self.label) && other.label === self.label) },
      { kind: 'tags', reviews: pick((other) => shared(other) >= RELATED_SHARED_MIN) },
    ];
    return groups.filter((group) => group.reviews.length > 0);
  };

  return {
    list: (query) => {
      const offset = given(query.cursor) ? Number(query.cursor) : 0;
      if (!Number.isInteger(offset) || offset < 0) {
        return 'invalid-cursor';
      }
      const match = matcher(query);
      const matches = published().map(card).filter(match.text);
      const listed = matches.filter((item) => match.decade(item) && match.year(item));
      return {
        ...page(listed, query, offset),
        facets: {
          tags: countTags(listed),
          decades: countYears(matches, decadeOf),
          years: countYears(matches.filter(match.decade), (year) => year),
        },
      };
    },
    read: (slugOrId) => {
      const review = find(slugOrId);
      return review === undefined
        ? undefined
        : {
            ...card(review),
            body: renderBodyMock(review.body),
            links: publicLinks(review),
            ...(review.archive?.parts === undefined || review.archive.parts.length < 2
              ? {}
              : {
                  parts: review.archive.parts.map((part) => ({
                    part_index: part.part_index,
                    artist: part.artist,
                    title: part.title,
                    year: part.year,
                    label: part.label,
                    cover: publicCover(part.cover ?? undefined),
                  })),
                }),
            albums: ALBUM_SERVICES.flatMap((service) => {
              const url = albumUrlOf(review, service);
              return url === undefined ? [] : [{ service, url }];
            }),
          };
    },
    related: (slug) => {
      const review = find(slug);
      return review === undefined ? undefined : related(review);
    },
    dossier: (slug) => {
      const review = find(slug);
      const dossier = review === undefined ? undefined : db.dossier(review.id);
      return dossier === undefined ? undefined : publicDossier(dossier);
    },
    partReferences: (slug) => {
      const review = find(slug);
      const parts = review?.archive?.parts ?? [];
      return parts.length < 2
        ? undefined
        : parts.map((part) => ({
            part_index: part.part_index,
            dossier:
              part.status === 'matched'
                ? publicDossier(
                    createDossierFixture(part.artist, part.title, review?.updated_at ?? ''),
                  )
                : null,
          }));
    },
    albumUrl: (slug, service) => {
      const review = find(slug);
      return review === undefined ? undefined : albumUrlOf(review, service);
    },
    hasCover: (coverId) =>
      published().some(
        (review) =>
          review.cover_id === coverId ||
          review.archive?.parts?.some((part) => part.cover?.id === coverId) === true,
      ),
  };
}
