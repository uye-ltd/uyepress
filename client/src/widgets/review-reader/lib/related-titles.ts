import type { RelatedKind } from '@/entities/published-review';

/** Headings of the groups of related reviews. */
export const RELATED_TITLES: Readonly<Record<RelatedKind, string>> = {
  artist: 'Same artist',
  label: 'Same label',
  tags: 'Shared tags',
};
