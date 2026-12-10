import { describe, expect, it } from 'vitest';

import { nearestPlayable } from '@/entities/playback';
import { makeAlbum } from '@tests/support/album';

const album = makeAlbum();
const titles = (track: { title: string } | undefined): string | undefined => track?.title;

describe('nearestPlayable', () => {
  it('steps over unplayable tracks in both directions', () => {
    const three = album.tracks[2]!;

    expect(titles(nearestPlayable(album, album.tracks[0]!, 1))).toBe('Three');
    expect(titles(nearestPlayable(album, three, -1))).toBe('One');
    expect(nearestPlayable(album, album.tracks[3]!, 1)).toBeUndefined();
    expect(nearestPlayable(album, album.tracks[0]!, -1)).toBeUndefined();
  });

  it('places a track that the album no longer lists by its position', () => {
    const gone = { id: 'gone', position: 3 };

    expect(titles(nearestPlayable(album, gone, 1))).toBe('Four');
    expect(titles(nearestPlayable(album, gone, -1))).toBe('One');
    expect(nearestPlayable(album, { id: 'gone', position: 9 }, 1)).toBeUndefined();
  });
});
