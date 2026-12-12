import type { Review, TechPart } from '@/entities/review';

/** The record shown in the review header. */
export interface HeaderRecord {
  readonly artist: string;
  readonly album: string;
  readonly year: number | null | undefined;
  readonly label: string | null | undefined;
}

/** Takes the record from the live tech part; blank artist or album fall back to the lookup query. */
export function headerRecord(review: Review, tech: TechPart): HeaderRecord {
  return {
    artist: tech.artist.trim() === '' ? review.artist_query : tech.artist,
    album: tech.title.trim() === '' ? review.album_query : tech.title,
    year: tech.year,
    label: tech.label,
  };
}
