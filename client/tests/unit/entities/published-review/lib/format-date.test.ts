import { describe, expect, it } from 'vitest';

import { formatPublishedDate } from '@/entities/published-review';

describe('formatPublishedDate', () => {
  it('formats Moscow calendar dates, and nothing for an invalid one', () => {
    expect(formatPublishedDate('2026-12-10T09:00:00Z')).toBe('10 Dec 2026');
    expect(formatPublishedDate('2026-12-10T09:00:00Z', 'long')).toBe('10 December 2026');
    expect(formatPublishedDate('2026-12-10T23:00:00Z')).toBe('11 Dec 2026');
    expect(formatPublishedDate('soon')).toBe('');
  });

  it('shows Undated for a missing date', () => {
    expect(formatPublishedDate(null)).toBe('Undated');
    expect(formatPublishedDate(null, 'long')).toBe('Undated');
  });
});
