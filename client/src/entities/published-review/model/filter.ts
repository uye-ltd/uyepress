import type { ReviewFilter, ReviewSort } from './published-review';

/** A filter with every field present, for query keys and requests. */
export interface NormalizedFilter {
  readonly q: string;
  readonly tags: readonly string[];
  readonly decade: number | undefined;
  readonly year: number | undefined;
  readonly sort: ReviewSort;
}

/** The filter with blank values removed and tags in a stable order, for query keys and requests. */
export function normalizeFilter(filter: ReviewFilter): NormalizedFilter {
  const q = filter.q?.trim() ?? '';
  return {
    q,
    tags: [...new Set(filter.tags ?? [])].sort(),
    decade: filter.decade,
    year: filter.year,
    sort: filter.sort ?? 'newest',
  };
}

/** How many filters narrow the list: each tag, and the decade or year. */
export function countFilters(filter: ReviewFilter): number {
  const time = filter.year !== undefined || filter.decade !== undefined ? 1 : 0;
  return (filter.tags?.length ?? 0) + time;
}

/** Adds `tag` to the filter, or removes it when it is there. */
export function toggleTag(filter: ReviewFilter, tag: string): ReviewFilter {
  const tags = filter.tags ?? [];
  return {
    ...filter,
    tags: tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag],
  };
}

/** The decade of a year, such as 1990 for 1994. */
export function decadeOf(year: number): number {
  return Math.floor(year / 10) * 10;
}
