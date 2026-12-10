import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createBandcampAdapter, PlaybackError } from '@/entities/playback';
import { makeAlbum } from '@tests/support/album';
import { FakeAudio } from '@tests/support/audio';
import { describePlaybackAdapterContract, makeContext } from '@tests/support/playback';

const album = makeAlbum();
const track = album.tracks[0]!;

let audio: FakeAudio;
let created: number;

beforeEach(() => {
  created = 0;
  audio = new FakeAudio();
  vi.stubGlobal(
    'Audio',
    vi.fn(function Audio() {
      created += 1;
      return audio;
    }),
  );
});

const streamUrl = vi.fn((_: string, id: string) => Promise.resolve(`https://bcbits.com/${id}`));

describe('createBandcampAdapter', () => {
  it('asks for a fresh URL at every start and reuses the audio element', async () => {
    const adapter = createBandcampAdapter({ streamUrl });
    const { context, sessions } = makeContext();
    streamUrl.mockClear();

    await adapter.start({ album, track, position: 0 }, context);
    sessions[0]?.stop();
    await adapter.start({ album, track, position: 12 }, context);

    expect(streamUrl).toHaveBeenCalledTimes(2);
    expect(streamUrl).toHaveBeenCalledWith(album.url, track.id);
    expect(created).toBe(1);
    expect(audio).toMatchObject({ src: `https://bcbits.com/${track.id}`, currentTime: 12 });
  });

  it('reports what plays, and the album duration until the stream knows its own', async () => {
    const { context } = makeContext();
    await createBandcampAdapter({ streamUrl }).start({ album, track, position: 0 }, context);

    audio.onplaying?.();
    expect(context.onProgress).toHaveBeenCalledWith({ playing: true, position: 0, duration: 100 });
    audio.duration = 99.5;
    audio.onplaying?.();
    expect(context.onProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({ duration: 99.5 }),
    );
    audio.onended?.();
    expect(context.onEnd).toHaveBeenCalledOnce();
    audio.onerror?.();
    expect(context.onError).toHaveBeenCalledWith(expect.any(PlaybackError));
  });

  it('pauses, resumes, seeks, and stops', async () => {
    const { context, sessions } = makeContext();
    await createBandcampAdapter({ streamUrl }).start({ album, track, position: 0 }, context);
    const session = sessions[0]!;

    await session.setPlaying(false);
    expect(audio.paused).toBe(true);
    await session.setPlaying(true);
    expect(audio.paused).toBe(false);
    await session.seek(33);
    expect(audio.currentTime).toBe(33);
    session.stop();
    expect(audio).toMatchObject({ paused: true, src: '', onerror: null, onended: null });
  });

  it('does not play once superseded', async () => {
    const { context, sessions } = makeContext(() => false);

    await createBandcampAdapter({ streamUrl }).start({ album, track, position: 0 }, context);

    expect(audio.play).not.toHaveBeenCalled();
    expect(sessions).toEqual([]);
  });

  it.each([
    ['NotAllowedError', /blocked/],
    ['NotSupportedError', /could not play/],
  ])('explains %s', async (name, message) => {
    audio.play.mockRejectedValue(new DOMException('', name));

    await expect(
      createBandcampAdapter({ streamUrl }).start(
        { album, track, position: 0 },
        makeContext().context,
      ),
    ).rejects.toThrow(message);
  });

  it('ignores a start the pause interrupted', async () => {
    audio.play.mockRejectedValue(new DOMException('', 'AbortError'));

    await expect(
      createBandcampAdapter({ streamUrl }).start(
        { album, track, position: 0 },
        makeContext().context,
      ),
    ).resolves.toBeUndefined();
  });
});

describePlaybackAdapterContract('createBandcampAdapter', () => ({
  adapter: createBandcampAdapter({ streamUrl }),
  album,
  isPlaying: () => !audio.paused,
  refuse: () => {
    streamUrl.mockRejectedValueOnce(new PlaybackError('x'));
  },
}));
