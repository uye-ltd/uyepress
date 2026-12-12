import { describe, expect, it } from 'vitest';

import { findAlbumLinks, parseAlbumUrl } from '@/widgets/album-player/model/album-links';
import { BANDCAMP_URL, SPOTIFY_URL } from '@tests/support/album';
import { makeTech } from '@tests/support/review';

describe('parseAlbumUrl', () => {
  it.each([
    ['spotify', `${SPOTIFY_URL}?si=abc`, SPOTIFY_URL],
    ['spotify', SPOTIFY_URL.replace('/album', '/intl-de/album'), SPOTIFY_URL],
    ['bandcamp', ` ${BANDCAMP_URL}/#x `, BANDCAMP_URL],
  ] as const)('reads a %s link', (service, text, url) => {
    expect(parseAlbumUrl(service, text)).toBe(url);
  });

  it.each([
    ['spotify', ''],
    ['spotify', 'https://open.spotify.com/album/4aaw'],
    ['spotify', SPOTIFY_URL.replace('album', 'track')],
    ['spotify', BANDCAMP_URL],
    ['bandcamp', BANDCAMP_URL.replace('https', 'http')],
    ['bandcamp', 'https://evil.com/album/x'],
    ['bandcamp', 'https://a:b@x.bandcamp.com/album/x'],
    ['bandcamp', 'https://x.bandcamp.com:444/album/x'],
    ['bandcamp', 'https://bandcamp.com/album/x'],
  ] as const)('rejects the %s link "%s"', (service, text) => {
    expect(parseAlbumUrl(service, text)).toBeUndefined();
  });
});

describe('findAlbumLinks', () => {
  it('counts a link hidden from the post', () => {
    const tech = makeTech({
      links: [
        { service: 'bandcamp', url: BANDCAMP_URL, enabled: false },
        { service: 'apple', url: 'https://music.apple.com/album/1', enabled: true },
      ],
    });

    expect(findAlbumLinks(tech)).toEqual({ bandcamp: BANDCAMP_URL });
  });
});
