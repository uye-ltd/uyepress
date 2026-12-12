import * as z from 'zod';

import type { ReviewFilter } from '@/entities/published-review';

// The router reads numbers in search params as numbers; text filters take them as text.
const text = z
  .preprocess((value) => (typeof value === 'number' ? String(value) : value), z.string())
  .optional()
  .catch(undefined);

/** Search params of the reader: the list filter, so that a filtered list can be shared. */
export const readerSearchSchema = z.object({
  q: text,
  /** Hashtags separated by commas. */
  tags: text,
  decade: z.number().int().multipleOf(10).optional().catch(undefined),
  year: z.number().int().optional().catch(undefined),
  sort: z.enum(['year', 'az']).optional().catch(undefined),
});

/** Search params of the reader. */
export type ReaderSearch = z.infer<typeof readerSearchSchema>;

/** The list filter the search params describe. */
export function toFilter(search: ReaderSearch): ReviewFilter {
  const tags = (search.tags ?? '').split(',').filter((tag) => tag !== '');
  return {
    q: search.q,
    tags,
    decade:
      search.decade ?? (search.year === undefined ? undefined : search.year - (search.year % 10)),
    year: search.year,
    sort: search.sort ?? 'newest',
  };
}

const nonEmpty = (text: string | undefined): string | undefined =>
  text === undefined || text === '' ? undefined : text;

/** Search params of a filter; defaults are left out, so that the plain list has a plain address. */
export function toSearch(filter: ReviewFilter): ReaderSearch {
  const search: Record<string, string | number | undefined> = {
    q: nonEmpty(filter.q?.trim()),
    tags: nonEmpty(filter.tags?.join(',')),
    decade: filter.decade,
    year: filter.year,
    sort: filter.sort === 'newest' ? undefined : filter.sort,
  };
  return Object.fromEntries(Object.entries(search).filter(([, value]) => value !== undefined));
}
