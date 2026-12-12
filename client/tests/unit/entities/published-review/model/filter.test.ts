import { describe, expect, it } from 'vitest';

import { countFilters, decadeOf, normalizeFilter, toggleTag } from '@/entities/published-review';

describe('review filter', () => {
  it('normalizes blanks, tag order, and the default order', () => {
    expect(normalizeFilter({ q: '  ', tags: ['rock', 'ambient', 'rock'] })).toEqual({
      q: '',
      tags: ['ambient', 'rock'],
      decade: undefined,
      year: undefined,
      sort: 'newest',
    });
  });

  it('counts tags and the time filter', () => {
    expect(countFilters({})).toBe(0);
    expect(countFilters({ tags: ['a', 'b'], decade: 1990, year: 1994 })).toBe(3);
  });

  it('toggles a tag', () => {
    expect(toggleTag({}, 'rock')).toEqual({ tags: ['rock'] });
    expect(toggleTag({ tags: ['rock', 'jazz'] }, 'rock')).toEqual({ tags: ['jazz'] });
  });

  it('finds the decade of a year', () => {
    expect(decadeOf(1994)).toBe(1990);
    expect(decadeOf(2000)).toBe(2000);
  });
});
