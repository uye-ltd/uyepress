import { describe, expect, it } from 'vitest';

import { describeProblem, hasUnpublishedChanges, lastSentAt } from '@/entities/review';
import { makePublication, makeReview } from '@tests/support/review';

describe('hasUnpublishedChanges', () => {
  const published = makePublication({ published_at: '2026-01-02T00:00:00Z' });

  it('compares the last save with the last send or edit', () => {
    expect(
      hasUnpublishedChanges(
        makeReview({
          status: 'published',
          publication: published,
          updated_at: '2026-01-01T00:00:00Z',
        }),
      ),
    ).toBe(false);
    expect(
      hasUnpublishedChanges(
        makeReview({
          status: 'published',
          publication: published,
          updated_at: '2026-01-03T00:00:00Z',
        }),
      ),
    ).toBe(true);
    const edited = { ...published, edited_at: '2026-01-04T00:00:00Z' };
    expect(lastSentAt(edited)).toBe('2026-01-04T00:00:00Z');
    expect(
      hasUnpublishedChanges(
        makeReview({
          status: 'published',
          publication: edited,
          updated_at: '2026-01-03T00:00:00Z',
        }),
      ),
    ).toBe(false);
  });

  it('is false for reviews that are not published', () => {
    expect(hasUnpublishedChanges(makeReview({ updated_at: '2030-01-01T00:00:00Z' }))).toBe(false);
    expect(hasUnpublishedChanges(makeReview({ status: 'published', publication: null }))).toBe(
      false,
    );
  });
});

describe('describeProblem', () => {
  it('explains each problem and falls back to the server message', () => {
    expect(describeProblem({ code: 'empty_body', message: '' })).toBe(
      'Add post text or fill in the tech part.',
    );
    expect(describeProblem({ code: 'no_cover', message: '' })).toBe('Select a cover.');
    expect(describeProblem({ code: 'no_public_cover_url', message: '' })).toMatch(/link preview/);
    expect(describeProblem({ code: 'too_long', message: 'Too long' })).toBe('Too long');
    expect(
      describeProblem(
        { code: 'too_long', message: '' },
        { length: 4100, limit: 4096, mode: 'text' },
      ),
    ).toBe('The post is 4 characters over the 4096-character message limit. Shorten it.');
  });
});
