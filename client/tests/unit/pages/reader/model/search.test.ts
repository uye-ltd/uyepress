import { describe, expect, it } from 'vitest';

import { readerSearchSchema } from '@/pages/reader';
import { toFilter, toSearch } from '@/pages/reader/model/search';

describe('reader search params', () => {
  it('reads the filter, taking numbers as text where text is expected', () => {
    const search = readerSearchSchema.parse({ q: 1990, tags: 'rock,jazz', year: 1994, sort: 'x' });

    expect(search).toEqual({ q: '1990', tags: 'rock,jazz', year: 1994 });
    expect(toFilter(search)).toEqual({
      q: '1990',
      tags: ['rock', 'jazz'],
      decade: 1990,
      year: 1994,
      sort: 'newest',
    });
  });

  it('writes only what narrows or orders the list', () => {
    expect(toSearch({ q: ' ', tags: [], sort: 'newest' })).toEqual({});
    expect(toSearch({ q: 'gb', tags: ['a', 'b'], decade: 2020, sort: 'az' })).toEqual({
      q: 'gb',
      tags: 'a,b',
      decade: 2020,
      sort: 'az',
    });
  });
});
