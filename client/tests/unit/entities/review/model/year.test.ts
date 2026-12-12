import { describe, expect, it } from 'vitest';

import { parseYear, sanitizeYearText, validateYear } from '@/entities/review';

describe('year helpers', () => {
  it('parses years from digits', () => {
    expect(parseYear('')).toBeNull();
    expect(parseYear('1999')).toBe(1999);
  });

  it('keeps at most four digits', () => {
    expect(sanitizeYearText('19a9-9x7')).toBe('1999');
    expect(sanitizeYearText('')).toBe('');
  });

  it('accepts only an empty text or a year in the server range', () => {
    expect(validateYear('')).toBeUndefined();
    expect(validateYear('1000')).toBeUndefined();
    expect(validateYear('9999')).toBeUndefined();
    expect(validateYear('199')).toBeDefined();
    expect(validateYear('0999')).toBeDefined();
  });
});
