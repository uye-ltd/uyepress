import type { ReviewSort } from '@/entities/published-review';

/** Names of the list orders. */
export const SORT_LABELS: Readonly<Record<ReviewSort, string>> = {
  newest: 'Newest',
  year: 'Year',
  az: 'A–Z',
};

/** Tags shown before `Show all`. */
export const TOP_TAGS = 8;
