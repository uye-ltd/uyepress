import type { Cover } from './cover';

/** Port for cover candidates of reviews. */
export interface CoverRepository {
  list(reviewId: string): Promise<Cover[]>;
  upload(reviewId: string, file: File): Promise<Cover>;
  /** URL of a cover's thumbnail, for lists that know only the cover ID. */
  thumbnailUrl(coverId: string): string;
}
