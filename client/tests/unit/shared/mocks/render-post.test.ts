import { describe, expect, it } from 'vitest';

import { renderPostMock } from '@/shared/mocks/render-post';
import { makeCover } from '@tests/support/cover';
import { makeTech } from '@tests/support/review';

describe('the MSW post renderer', () => {
  const emptyTech = makeTech({
    artist: '',
    title: '',
    year: null,
    label: null,
    links: [],
    tags: [],
  });

  it('handles empty paragraphs and empty quotes', () => {
    const body = {
      content: [
        {},
        { type: 'paragraph', content: [{ type: 'hardBreak' }] },
        { type: 'blockquote', content: [{ type: 'paragraph' }] },
      ],
    };
    expect(renderPostMock(body, emptyTech, 'caption', null)).toMatchObject({
      text: '',
      entities: [],
      problems: [{ code: 'empty_body' }, { code: 'no_cover' }],
    });
  });

  it('renders quote lines, line breaks, trimmed marks, and streaming links in UTF-16 units', () => {
    const bold = { type: 'bold' };
    const body = {
      content: [
        {
          type: 'blockquote',
          content: [
            {
              content: [
                { text: '  🎵', marks: [bold] },
                { text: 'a', marks: [bold] },
              ],
            },
            {
              content: [
                { text: 'b' },
                { type: 'hardBreak' },
                {
                  text: 'c',
                  marks: [
                    { type: 'link' },
                    { type: 'link', attrs: { href: 'https://example.org/' } },
                  ],
                },
              ],
            },
          ],
        },
        { content: [{ text: 'd' }, { type: 'hardBreak', marks: [{ type: 'code' }] }] },
      ],
    };
    const tech = makeTech({
      artist: ' Artist ',
      title: 'Album',
      year: 2020,
      label: 'Label',
      tags: ['ambient'],
      links: [
        { service: 'apple', url: 'https://example.org/apple', enabled: true },
        { service: 'spotify', url: 'https://example.org/spotify', enabled: true },
        { service: 'bandcamp', url: 'https://example.org/bandcamp', enabled: false },
      ],
    });
    const { text, entities, problems } = renderPostMock(
      body,
      tech,
      'text',
      makeCover({ public_url: 'https://example.org/cover' }),
    );
    expect(text).toBe(
      '🎵a\nb\nc\n\nd\n\n\nArtist\nAlbum, 2020\n(Label)\n\n#ambient\n\napple // spotify',
    );
    expect(entities).toEqual(
      expect.arrayContaining([
        { type: 'blockquote', offset: 0, length: 7 },
        { type: 'bold', offset: 0, length: 3 },
        { type: 'text_link', offset: 6, length: 1, url: 'https://example.org/' },
      ]),
    );
    expect(problems).toEqual([]);
  });

  it('reports the text limit and a missing public URL on an uploaded cover', () => {
    const body = { content: [{ content: [{ text: 'x'.repeat(4097) }] }] };
    expect(renderPostMock(body, emptyTech, 'text', makeCover({ public_url: null }))).toMatchObject({
      length: 4097,
      problems: [{ code: 'too_long' }, { code: 'no_public_cover_url' }],
    });
  });
});
