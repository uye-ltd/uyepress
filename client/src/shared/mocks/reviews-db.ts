import type {
  Cover,
  Dossier,
  Identity,
  LinkService,
  RecordIdentity,
  Review,
  ReviewStatus,
  ReviewSummary,
  TagSuggestion,
  TechPart,
  UpdateReview,
} from '@/shared/api';

import { createDossierFixture } from './dossier-fixture';
import { slugBase, uniqueSlug } from './slugs';

const SERVICES: readonly LinkService[] = ['apple', 'spotify', 'yandex', 'youtube', 'bandcamp'];
const TAG_KINDS = ['genre', 'secondary_genre', 'style'];

interface Hints {
  readonly year: number | null;
  readonly label: string | null;
}

interface StoredReview {
  review: Review;
  hints: Hints;
  queuedAt: number;
  dossier: Dossier | null;
  covers: Cover[];
}

/** In-memory reviews, dossiers, and covers behind the mock handlers. */
export interface ReviewsDb {
  list(filter?: { status?: ReviewStatus | null; q?: string | null }): ReviewSummary[];
  /** Every review, newest change first. */
  all(): Review[];
  find(id: string): Review | undefined;
  create(artist: string, album: string, hints?: Partial<Hints>): Review;
  update(id: string, changes: UpdateReview): Review | undefined | 'unknown-cover';
  remove(id: string): boolean;
  lookup(id: string): Review | undefined | 'conflict';
  dossier(id: string): Dossier | undefined;
  tagSuggestions(id: string): TagSuggestion[] | undefined;
  covers(id: string): Cover[] | undefined;
  addCover(id: string, upload: { width: number; height: number }): Cover | undefined;
  hasCover(coverId: string): boolean;
  findCover(coverId: string): Cover | undefined;
  /** Stores a review changed elsewhere, such as by publishing; keeps `updated_at` as given. */
  replace(review: Review): void;
  reset(): void;
}

/** A review that starts published, with the author's text and tech part. */
export interface SeedPublication {
  /** Publication time, ISO 8601. */
  readonly at: string;
  readonly channel?: string;
  readonly year?: number | null;
  readonly label?: string | null;
  readonly tags?: readonly string[];
  /** Paragraphs of the body. */
  readonly body?: readonly string[];
}

/** A review to start with: artist and album, whether its lookup has completed, and its publication. */
export interface SeedReview {
  readonly artist: string;
  readonly album: string;
  readonly done?: boolean;
  readonly published?: SeedPublication;
}

export interface ReviewsDbOptions {
  /** How long a queued lookup takes; it is running for the second half. */
  readonly lookupDelayMs?: number;
  readonly seed?: readonly SeedReview[];
  readonly now?: () => number;
}

let messageIds = 100;

/** A body of plain paragraphs. */
function bodyOf(paragraphs: readonly string[]): Review['body'] {
  return {
    type: 'doc',
    content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
  };
}

/** Turns a lookup-completed review into one published to a channel, as the seed describes it. */
function publishSeed(review: Review, seed: SeedPublication): Review {
  const channel = seed.channel ?? 'uyebar radio';
  const messageId = (messageIds += 1);
  return {
    ...review,
    status: 'published',
    body: bodyOf(seed.body ?? []),
    tech: {
      ...review.tech,
      ...(seed.year === undefined ? {} : { year: seed.year }),
      ...(seed.label === undefined ? {} : { label: seed.label }),
      ...(seed.tags === undefined ? {} : { tags: [...seed.tags] }),
    },
    publication: {
      id: crypto.randomUUID(),
      kind: 'channel',
      mode: review.post_mode,
      channel_id: null,
      channel_title: channel,
      message_id: messageId,
      message_url: `https://t.me/uyebar/${String(messageId)}`,
      silent: false,
      scheduled_at: null,
      published_at: seed.at,
      edited_at: null,
      error: null,
    },
  };
}

/** Normalizes a tag name into a hashtag like the server. */
function hashtag(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replaceAll(/[\s-]+/g, '_')
    .replaceAll(/[^\p{L}\p{N}_]/gu, '');
}

function emptyTech(artist: string, title: string, hints: Hints): TechPart {
  return {
    artist,
    title,
    year: hints.year,
    label: hints.label,
    tags: [],
    links: SERVICES.map((service) => ({ service, url: null, enabled: true })),
    extra_links: [],
  };
}

function isRecord(identity: Identity): identity is RecordIdentity {
  return identity.kind !== 'artist' && identity.kind !== 'label';
}

function recordFacts(dossier: Dossier): { year: number | null; label: string | null } {
  const identity = dossier.identity;
  if (!isRecord(identity)) {
    return { year: null, label: null };
  }
  const date = identity.date?.value;
  return {
    year: date === undefined ? null : Number(date.slice(0, 4)),
    label: identity.labels?.[0]?.name ?? null,
  };
}

function albumLink(dossier: Dossier, service: LinkService): string | null {
  return (
    dossier.links?.find((link) => link.service === service && link.target === 'album')?.url ?? null
  );
}

/** The author's year and label beat the found ones; a label matching ignoring case takes the found spelling. */
function withHints(found: { year: number | null; label: string | null }, hints: Hints) {
  const sameLabel = found.label?.toLowerCase() === hints.label?.toLowerCase();
  return {
    year: hints.year ?? found.year,
    label: hints.label === null || sameLabel ? found.label : hints.label,
  };
}

function techFrom(dossier: Dossier, artist: string, title: string, hints: Hints): TechPart {
  return {
    artist,
    title,
    ...withHints(recordFacts(dossier), hints),
    tags: rank(dossier)
      .slice(0, 4)
      .map((tag) => tag.hashtag),
    links: SERVICES.map((service) => ({
      service,
      url: albumLink(dossier, service),
      enabled: true,
    })),
    extra_links: [],
  };
}

function normalizeTech(tech: TechPart): TechPart {
  const label = tech.label?.trim() ?? '';
  const tags = (tech.tags ?? []).map(hashtag).filter((tag) => tag !== '');
  return {
    ...tech,
    label: label === '' ? null : label,
    tags: [...new Set(tags)],
    extra_links: (tech.extra_links ?? []).map((link) => ({
      ...link,
      name: link.name.trim(),
      url: link.url.trim(),
    })),
  };
}

/** Applies a partial update the way the server does. */
function applyChanges(review: Review, changes: UpdateReview, updatedAt: string): Review {
  const next: Review = { ...review, updated_at: updatedAt };
  if (changes.body !== undefined) {
    next.body = changes.body;
  }
  if (changes.tech !== undefined && changes.tech !== null) {
    next.tech = normalizeTech(changes.tech);
  }
  if (changes.post_mode !== undefined && changes.post_mode !== null) {
    next.post_mode = changes.post_mode;
  }
  if (changes.cover_id !== undefined) {
    next.cover_id = changes.cover_id;
  }
  return next;
}

function rank(dossier: Dossier): TagSuggestion[] {
  return (dossier.tags ?? [])
    .filter((tag) => TAG_KINDS.includes(tag.kind ?? 'tag'))
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0) || b.sources.length - a.sources.length)
    .map((tag) => ({
      name: tag.name,
      hashtag: hashtag(tag.name),
      kind: tag.kind ?? 'tag',
      weight: tag.weight ?? null,
      source_count: tag.sources.length,
    }));
}

function makeCover(
  reviewId: string,
  position: number,
  fields: Pick<Cover, 'origin' | 'source' | 'width' | 'height' | 'public_url' | 'source_format'>,
): Cover {
  const id = `${reviewId.slice(0, 8)}-cover-${String(position)}-${crypto.randomUUID().slice(0, 8)}`;
  return {
    ...fields,
    id,
    position,
    has_thumbnail: true,
    image_url: `/api/v1/covers/${id}/image`,
    thumbnail_url: `/api/v1/covers/${id}/thumbnail`,
  };
}

/** Creates the mock storage; lookups finish after `lookupDelayMs`, or fail for artists named "fail". */
export function createReviewsDb({
  lookupDelayMs = 0,
  seed = [],
  now = Date.now,
}: ReviewsDbOptions = {}): ReviewsDb {
  let reviews = new Map<string, StoredReview>();
  const iso = (): string => new Date(now()).toISOString();

  // Like the server: a slug follows the record until the review is published.
  const withSlug = (review: Review): Review => {
    if (review.status === 'published' && review.slug !== undefined && review.slug !== null) {
      return review;
    }
    const base = slugBase(
      review.tech.artist.trim() || review.artist_query,
      review.tech.title.trim() || review.album_query,
    );
    const taken = (slug: string): boolean =>
      [...reviews.values()].some(
        (stored) => stored.review.id !== review.id && stored.review.slug === slug,
      );
    return { ...review, slug: uniqueSlug(base, review.slug ?? null, taken) };
  };

  const complete = (stored: StoredReview): void => {
    const { review } = stored;
    if (/fail/i.test(review.artist_query)) {
      stored.review = {
        ...review,
        lookup_status: 'failed',
        lookup_error: 'No source answered in time',
      };
      return;
    }
    const dossier = createDossierFixture(review.artist_query, review.album_query, iso());
    const auto = techFrom(dossier, review.artist_query, review.album_query, stored.hints);
    const previous =
      review.tech_auto ?? emptyTech(review.artist_query, review.album_query, stored.hints);
    const tech = Object.fromEntries(
      Object.entries(review.tech).map(([key, value]) => [
        key,
        JSON.stringify(value) === JSON.stringify(previous[key as keyof TechPart])
          ? auto[key as keyof TechPart]
          : value,
      ]),
    ) as TechPart;
    if (stored.covers.every((cover) => cover.origin !== 'deadwax')) {
      stored.covers = [
        ...stored.covers,
        makeCover(review.id, stored.covers.length, {
          origin: 'deadwax',
          source: 'bandcamp',
          width: 1200,
          height: 1200,
          public_url: 'https://f4.bcbits.com/img/a1_10.jpg',
          source_format: 'JPEG',
        }),
        makeCover(review.id, stored.covers.length + 1, {
          origin: 'deadwax',
          source: 'discogs',
          width: 600,
          height: 600,
          public_url: null,
          source_format: 'PNG',
        }),
      ];
    }
    stored.dossier = dossier;
    stored.review = withSlug({
      ...review,
      tech,
      tech_auto: auto,
      cover_id: review.cover_id ?? stored.covers[0]?.id ?? null,
      lookup_status: 'done',
      lookup_error: null,
      updated_at: iso(),
    });
  };

  // Lookups progress when the review is read, like a background job polled by the client.
  const advance = (stored: StoredReview): StoredReview => {
    const status = stored.review.lookup_status;
    if (status === 'pending' || status === 'running') {
      const elapsed = now() - stored.queuedAt;
      if (elapsed >= lookupDelayMs) {
        complete(stored);
      } else if (elapsed >= lookupDelayMs / 2) {
        stored.review = { ...stored.review, lookup_status: 'running' };
      }
    }
    return stored;
  };

  const get = (id: string): StoredReview | undefined => {
    const stored = reviews.get(id);
    return stored === undefined ? undefined : advance(stored);
  };

  const summary = ({ review }: StoredReview): ReviewSummary => ({
    id: review.id,
    artist: review.tech.artist || review.artist_query,
    album: review.tech.title || review.album_query,
    status: review.status,
    lookup_status: review.lookup_status,
    cover_id: review.cover_id,
    updated_at: review.updated_at,
    year: review.tech.year ?? null,
    label: review.tech.label ?? null,
  });

  const create = (artist: string, album: string, given: Partial<Hints> = {}): Review => {
    const at = iso();
    const hints: Hints = { year: given.year ?? null, label: given.label ?? null };
    const review: Review = withSlug({
      id: crypto.randomUUID(),
      artist_query: artist,
      album_query: album,
      status: 'draft',
      post_mode: 'caption',
      body: null,
      tech: emptyTech(artist, album, hints),
      tech_auto: null,
      publication: null,
      cover_id: null,
      lookup_status: 'pending',
      lookup_error: null,
      created_at: at,
      updated_at: at,
    });
    reviews.set(review.id, { review, hints, queuedAt: now(), dossier: null, covers: [] });
    return review;
  };

  const load = (): void => {
    reviews = new Map();
    for (const item of seed) {
      const review = create(item.artist, item.album);
      const stored = reviews.get(review.id);
      if (stored === undefined) {
        continue;
      }
      if (item.done === true || item.published !== undefined) {
        complete(stored);
      }
      if (item.published !== undefined) {
        stored.review = withSlug(publishSeed(stored.review, item.published));
      }
    }
  };
  load();

  return {
    list: (filter = {}) => {
      const words = (filter.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      return [...reviews.values()]
        .map((stored) => summary(advance(stored)))
        .filter((item) => (filter.status ?? null) === null || item.status === filter.status)
        .filter((item) =>
          words.every((word) => `${item.artist} ${item.album}`.toLowerCase().includes(word)),
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    },
    all: () =>
      [...reviews.values()]
        .map((stored) => advance(stored).review)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    find: (id) => get(id)?.review,
    create,
    update: (id, changes) => {
      const stored = get(id);
      if (stored === undefined) {
        return undefined;
      }
      const coverId = changes.cover_id ?? null;
      if (coverId !== null && !stored.covers.some((cover) => cover.id === coverId)) {
        return 'unknown-cover';
      }
      stored.review = withSlug(applyChanges(stored.review, changes, iso()));
      return stored.review;
    },
    remove: (id) => reviews.delete(id),
    lookup: (id) => {
      const stored = get(id);
      if (stored === undefined) {
        return undefined;
      }
      if (stored.review.lookup_status === 'pending' || stored.review.lookup_status === 'running') {
        return 'conflict';
      }
      stored.queuedAt = now();
      stored.review = { ...stored.review, lookup_status: 'pending', lookup_error: null };
      return stored.review;
    },
    dossier: (id) => get(id)?.dossier ?? undefined,
    tagSuggestions: (id) => {
      const stored = get(id);
      if (stored === undefined) {
        return undefined;
      }
      return stored.dossier === null ? [] : rank(stored.dossier);
    },
    covers: (id) => get(id)?.covers,
    addCover: (id, { width, height }) => {
      const stored = get(id);
      if (stored === undefined) {
        return undefined;
      }
      const cover = makeCover(id, stored.covers.length, {
        origin: 'upload',
        source: null,
        width,
        height,
        public_url: null,
        source_format: 'PNG',
      });
      stored.covers = [...stored.covers, cover];
      if (stored.review.cover_id === null) {
        stored.review = { ...stored.review, cover_id: cover.id, updated_at: iso() };
      }
      return cover;
    },
    hasCover: (coverId) =>
      [...reviews.values()].some((stored) => stored.covers.some((cover) => cover.id === coverId)),
    findCover: (coverId) => {
      for (const stored of reviews.values()) {
        const cover = stored.covers.find((candidate) => candidate.id === coverId);
        if (cover !== undefined) {
          return cover;
        }
      }
      return undefined;
    },
    replace: (review) => {
      const stored = reviews.get(review.id);
      if (stored !== undefined) {
        stored.review = review;
      }
    },
    reset: load,
  };
}
