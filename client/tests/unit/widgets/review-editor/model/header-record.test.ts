import { describe, expect, it } from 'vitest';

import { headerRecord } from '@/widgets/review-editor/model/header-record';
import { makeReview, makeTech } from '@tests/support/review';

describe('headerRecord', () => {
  it('takes the record from the live tech part', () => {
    const review = makeReview({ artist_query: 'daniel', album_query: 'animosity' });
    const tech = makeTech({
      artist: 'Daniel Crommie',
      title: 'Animosity',
      year: 1988,
      label: 'New Weave',
    });

    expect(headerRecord(review, tech)).toEqual({
      artist: 'Daniel Crommie',
      album: 'Animosity',
      year: 1988,
      label: 'New Weave',
    });
  });

  it('falls back to the lookup query for a blank artist or album', () => {
    const review = makeReview({ artist_query: 'daniel crommie', album_query: 'animosity' });
    const tech = makeTech({ artist: '  ', title: '' });

    expect(headerRecord(review, tech)).toMatchObject({
      artist: 'daniel crommie',
      album: 'animosity',
    });
  });
});
