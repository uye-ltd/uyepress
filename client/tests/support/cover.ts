import { CoverReviewNotFoundError } from '@/entities/cover';
import type { Cover, CoverRepository } from '@/entities/cover';

/** A cover candidate with sensible defaults. */
export function makeCover(overrides: Partial<Cover> = {}): Cover {
  const id = overrides.id ?? 'cover-1';
  return {
    id,
    origin: 'deadwax',
    source: 'bandcamp',
    width: 1200,
    height: 1200,
    source_format: 'JPEG',
    position: 0,
    public_url: null,
    has_thumbnail: true,
    image_url: `/api/v1/covers/${id}/image`,
    thumbnail_url: `/api/v1/covers/${id}/thumbnail`,
    ...overrides,
  };
}

/** In-memory `CoverRepository`: covers by review ID. */
export function createFakeCoverRepository(covers: Record<string, Cover[]> = {}): CoverRepository {
  let next = 1;
  return {
    list: (reviewId) =>
      Promise.resolve().then(() => {
        const list = covers[reviewId];
        if (list === undefined) {
          throw new CoverReviewNotFoundError(reviewId);
        }
        return [...list];
      }),
    upload: (reviewId) =>
      Promise.resolve().then(() => {
        const cover = makeCover({
          id: `upload-${String(next++)}`,
          origin: 'upload',
          source: null,
          width: 1000,
          height: 1000,
        });
        covers[reviewId] = [...(covers[reviewId] ?? []), cover];
        return cover;
      }),
    thumbnailUrl: (coverId) => `/api/v1/covers/${coverId}/thumbnail`,
  };
}
