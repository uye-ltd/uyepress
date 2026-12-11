import { MAX_TAGS } from './limits';

/** Turns a tag name into a hashtag body as the server does: `Dungeon Synth` becomes `dungeon_synth`. */
export function normalizeHashtag(name: string): string {
  const lowered = name
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replaceAll(/[\s-]+/g, '_');
  return lowered
    .replaceAll(/[^\p{L}\p{N}_]/gu, '')
    .replaceAll(/_+/g, '_')
    .replaceAll(/^_|_$/g, '');
}

/** Adds a hashtag unless it is empty, already present, or the list is full. */
export function addHashtag(tags: readonly string[], name: string): string[] {
  const tag = normalizeHashtag(name);
  return tag === '' || tags.includes(tag) || tags.length >= MAX_TAGS ? [...tags] : [...tags, tag];
}

/** Renames a hashtag in place unless the new name is empty or already present. */
export function renameHashtag(tags: readonly string[], tag: string, name: string): string[] {
  const renamed = normalizeHashtag(name);
  return renamed === '' || tags.includes(renamed)
    ? [...tags]
    : tags.map((other) => (other === tag ? renamed : other));
}
