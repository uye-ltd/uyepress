import { describe, expect, it } from 'vitest';

import {
  isAllowedLink,
  normalizeLink,
  toEditorContent,
  toReviewBody,
} from '@/features/edit-review-body/model/body';

describe('toReviewBody', () => {
  it('keeps only the contract nodes and marks, and links with href alone', () => {
    const body = toReviewBody({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { textAlign: 'left' },
          content: [
            { type: 'text', text: 'a', marks: [{ type: 'bold' }, { type: 'highlight' }] },
            { type: 'hardBreak' },
            {
              type: 'text',
              text: 'b',
              marks: [
                { type: 'link', attrs: { href: 'https://x.org', target: '_blank', rel: null } },
              ],
            },
            { type: 'text', text: 'c', marks: [{ type: 'link', attrs: {} }] },
            { type: 'image' },
          ],
        },
        { type: 'blockquote', content: [{ type: 'paragraph' }, { type: 'heading' }] },
        { type: 'heading', content: [{ type: 'text', text: 'dropped' }] },
      ],
    });

    expect(body).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'a', marks: [{ type: 'bold' }] },
            { type: 'hardBreak' },
            {
              type: 'text',
              text: 'b',
              marks: [{ type: 'link', attrs: { href: 'https://x.org' } }],
            },
            { type: 'text', text: 'c' },
          ],
        },
        { type: 'blockquote', content: [{ type: 'paragraph' }] },
      ],
    });
    expect(toReviewBody({})).toEqual({ type: 'doc', content: [] });
    expect(toEditorContent(null)).toMatchObject({ type: 'doc' });
  });

  it('accepts http, https, and tg links and adds a missing scheme', () => {
    expect(normalizeLink(' example.org ')).toBe('https://example.org');
    expect(normalizeLink('tg://resolve?domain=x')).toBe('tg://resolve?domain=x');
    expect(isAllowedLink('https://example.org')).toBe(true);
    expect(isAllowedLink('tg://resolve?domain=x')).toBe(true);
    expect(isAllowedLink('javascript:alert(1)')).toBe(false);
  });
});
