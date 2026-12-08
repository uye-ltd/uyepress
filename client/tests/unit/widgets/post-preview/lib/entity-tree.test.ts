import { describe, expect, it } from 'vitest';

import { toPostNodes } from '@/widgets/post-preview/lib/entity-tree';
import type { PostNode } from '@/widgets/post-preview/lib/entity-tree';

/** Writes nodes as `type[...]` markup to compare trees at a glance. */
function markup(nodes: readonly PostNode[]): string {
  return nodes
    .map((node) =>
      node.kind === 'text' ? node.text : `${node.entity.type}[${markup(node.children)}]`,
    )
    .join('');
}

describe('toPostNodes', () => {
  it('returns plain text without entities', () => {
    expect(toPostNodes('Hello', [])).toEqual([{ kind: 'text', text: 'Hello' }]);
    expect(toPostNodes('', [])).toEqual([]);
  });

  it('nests inner entities inside outer ones', () => {
    const nodes = toPostNodes('Bold and italic', [
      { type: 'italic', offset: 5, length: 3 },
      { type: 'bold', offset: 0, length: 15 },
    ]);

    expect(markup(nodes)).toBe('bold[Bold italic[and] italic]');
  });

  it('slices by UTF-16 code units, so emoji count two', () => {
    // "🎧" is a surrogate pair: offsets after it are shifted by two.
    const nodes = toPostNodes('🎧 drones 🎛 knobs', [
      { type: 'bold', offset: 3, length: 6 },
      { type: 'spoiler', offset: 10, length: 2 },
    ]);

    expect(markup(nodes)).toBe('🎧 bold[drones] spoiler[🎛] knobs');
  });

  it('splits an entity that crosses another one', () => {
    const nodes = toPostNodes('abcd', [
      { type: 'bold', offset: 0, length: 3 },
      { type: 'italic', offset: 2, length: 2 },
    ]);

    expect(markup(nodes)).toBe('bold[abitalic[c]]italic[d]');
  });

  it('orders entities of the same span outer first and keeps link URLs', () => {
    const nodes = toPostNodes('link', [
      { type: 'code', offset: 0, length: 4 },
      { type: 'text_link', offset: 0, length: 4, url: 'https://x.test' },
    ]);

    expect(markup(nodes)).toBe('text_link[code[link]]');
    expect(nodes[0]).toMatchObject({ entity: { url: 'https://x.test' } });
  });

  it('ignores empty and out-of-range entities', () => {
    const nodes = toPostNodes('ab', [
      { type: 'bold', offset: 1, length: 0 },
      { type: 'italic', offset: 1, length: 10 },
    ]);

    expect(markup(nodes)).toBe('aitalic[b]');
  });
});
