import { describe, expect, it } from 'vitest';

import { addHashtag, normalizeHashtag } from '@/features/edit-tech-part';
import { renameHashtag } from '@/features/edit-tech-part/model/hashtag';
import { MAX_TAGS } from '@/features/edit-tech-part/model/limits';
import { differsFromAuto, resetField } from '@/features/edit-tech-part/model/tech-fields';
import { makeTech } from '@tests/support/review';

describe('normalizeHashtag', () => {
  it.each([
    ['Dungeon Synth', 'dungeon_synth'],
    ['#Post-Rock', 'post_rock'],
    ['  lo - fi  ', 'lo_fi'],
    ['Drum & Bass', 'drum_bass'],
    ['Тёмный эмбиент', 'тёмный_эмбиент'],
    ['---', ''],
  ])('turns %j into %j', (name, hashtag) => {
    expect(normalizeHashtag(name)).toBe(hashtag);
  });

  it('adds a hashtag once and ignores empty ones', () => {
    expect(addHashtag(['drone'], 'Drone')).toEqual(['drone']);
    expect(addHashtag(['drone'], '!!')).toEqual(['drone']);
    expect(addHashtag([], 'Space Ambient')).toEqual(['space_ambient']);
  });
});

describe('renameHashtag', () => {
  it('normalizes the name and keeps the position', () => {
    expect(renameHashtag(['a', 'b', 'c'], 'b', '#Post-Rock')).toEqual(['a', 'post_rock', 'c']);
  });

  it.each(['', '!!', 'c', 'b'])('keeps the tags for %j', (name) => {
    expect(renameHashtag(['a', 'b', 'c'], 'b', name)).toEqual(['a', 'b', 'c']);
  });
});

describe('tech fields', () => {
  it('compares and resets fields against the dossier values', () => {
    const auto = makeTech({ year: 2023, label: 'Cold Spring' });
    const tech = makeTech({ year: 2024 });

    expect(differsFromAuto(tech, null, 'year')).toBe(false);
    expect(differsFromAuto(tech, auto, 'year')).toBe(true);
    expect(differsFromAuto(tech, auto, 'artist')).toBe(false);
    expect(resetField(tech, auto, 'year').year).toBe(2023);
  });
});

describe('addHashtag limit', () => {
  it('refuses a tag beyond the limit', () => {
    const full = Array.from({ length: MAX_TAGS }, (_, index) => `tag${String(index)}`);

    expect(addHashtag(full, 'extra')).toEqual(full);
    expect(addHashtag(full.slice(1), 'extra')).toHaveLength(MAX_TAGS);
  });
});
