import { describe, expect, it } from 'vitest';

import {
  coverFormat,
  coverResolution,
  coverSource,
} from '@/features/pick-cover/model/describe-cover';
import { makeCover } from '@tests/support/cover';

describe('describing a cover', () => {
  it('capitalises known sources and joins several', () => {
    expect(coverSource(makeCover({ source: 'bandcamp' }))).toBe('Bandcamp');
    expect(coverSource(makeCover({ source: 'itunes, discogs' }))).toBe('iTunes, Discogs');
    expect(coverSource(makeCover({ source: 'caa' }))).toBe('Cover Art Archive');
    expect(coverSource(makeCover({ source: 'somewhere' }))).toBe('Somewhere');
    expect(coverSource(makeCover({ source: null }))).toBe('Dossier');
    expect(coverSource(makeCover({ origin: 'upload', source: 'a.png' }))).toBe('Upload');
  });

  it('writes the resolution and tolerates a missing format', () => {
    expect(coverResolution(makeCover({ width: 1200, height: 1000 }))).toBe('1200 × 1000');
    expect(coverFormat(makeCover({ source_format: 'WEBP' }))).toBe('WEBP');
    expect(coverFormat(makeCover({ source_format: null }))).toBeNull();
    const old: Record<string, unknown> = { ...makeCover() };
    delete old['source_format'];
    expect(coverFormat(old as never)).toBeNull();
  });
});
