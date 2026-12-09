import { describe, expect, it } from 'vitest';

import {
  appendSource,
  validateSourceName,
  validateSourceUrl,
} from '@/features/edit-tech-part/model/extra-links';

describe('validateSourceName', () => {
  const existing = [{ name: 'Discogs', url: 'https://d.test' }];

  it('accepts a trimmed name', () => {
    expect(validateSourceName('  Музыка 🎵 ', existing)).toBeUndefined();
  });

  it.each([
    ['   ', 'Enter a name'],
    ['x'.repeat(41), 'Use at most 40 characters'],
    ['a\nb', 'Remove control characters and line breaks'],
    ['a\tb', 'Remove control characters and line breaks'],
    ['a // b', 'The name must not contain //'],
    [' discogs ', 'This name is already used'],
    ['Spotify', 'This name is already used'],
    ['apple', 'This name is already used'],
    ['Apple Music', 'This name is already used'],
  ])('rejects %j', (name, message) => {
    expect(validateSourceName(name, existing)).toBe(message);
  });

  it('allows exactly 40 characters', () => {
    expect(validateSourceName('x'.repeat(40), [])).toBeUndefined();
  });
});

describe('validateSourceUrl', () => {
  it.each(['https://a.test', ' http://a.test/x?y=1 '])('accepts %j', (url) => {
    expect(validateSourceUrl(url)).toBeUndefined();
  });

  it.each(['', '  ', 'a.test', 'ftp://a.test', 'javascript:alert(1)', 'https://', 'https:///x'])(
    'rejects %j',
    (url) => {
      expect(validateSourceUrl(url)).toBeDefined();
    },
  );

  it('rejects over 2048 characters', () => {
    expect(validateSourceUrl(`https://a.test/${'x'.repeat(2048)}`)).toBe(
      'Use at most 2048 characters',
    );
  });
});

describe('appendSource', () => {
  it('appends a trimmed enabled source', () => {
    expect(appendSource([], ' A ', ' https://a.test ')).toEqual([
      { name: 'A', url: 'https://a.test', enabled: true },
    ]);
  });
});
