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

describe('createBandcampAdapter after a failure', () => {
  const refreshed = { refresh: true };
  const streams = () =>
    vi.fn((_: string, id: string, options?: { refresh?: boolean }) =>
      Promise.resolve(`https://bcbits.com/${id}${options?.refresh === true ? '-fresh' : ''}`),
    );

  it('retries a stream that fails to play on a fresh URL, at the same position', async () => {
    const urls = streams();
    audio.play.mockRejectedValueOnce(new DOMException('', 'NotSupportedError'));
    const { context } = makeContext();

    await createBandcampAdapter({ streamUrl: urls }).start({ album, track, position: 12 }, context);

    expect(urls).toHaveBeenNthCalledWith(1, album.url, track.id);
    expect(urls).toHaveBeenNthCalledWith(2, album.url, track.id, refreshed);
    expect(audio).toMatchObject({ src: `https://bcbits.com/${track.id}-fresh`, currentTime: 12 });
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(context.onError).not.toHaveBeenCalled();
  });

  it('retries once when the stream breaks in the middle, and resumes where it stopped', async () => {
    const urls = streams();
    const { context } = makeContext();
    await createBandcampAdapter({ streamUrl: urls }).start({ album, track, position: 0 }, context);
    audio.currentTime = 41;

    audio.onerror?.();

    await vi.waitFor(() => {
      expect(audio).toMatchObject({ src: `https://bcbits.com/${track.id}-fresh`, currentTime: 41 });
    });
    expect(urls).toHaveBeenCalledTimes(2);

    // The retry is spent: the next failure is reported.
    audio.onerror?.();
    await vi.waitFor(() => {
      expect(context.onError).toHaveBeenCalledWith(expect.any(PlaybackError));
    });
    expect(urls).toHaveBeenCalledTimes(2);
  });

  it('reports a failure of the retry itself', async () => {
    audio.play.mockRejectedValue(new DOMException('', 'NotSupportedError'));
    const urls = streams();

    await expect(
      createBandcampAdapter({ streamUrl: urls }).start(
        { album, track, position: 0 },
        makeContext().context,
      ),
    ).rejects.toThrow(/could not play/);

    expect(urls).toHaveBeenCalledTimes(2);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it('reports a refused URL request of the retry', async () => {
    const urls = vi
      .fn<(...args: [string, string, { refresh?: boolean }?]) => Promise<string>>()
      .mockResolvedValueOnce('https://bcbits.com/first')
      .mockRejectedValueOnce(new PlaybackError('gone'));
    audio.play.mockRejectedValueOnce(new DOMException('', 'NotSupportedError'));

    await expect(
      createBandcampAdapter({ streamUrl: urls }).start(
        { album, track, position: 0 },
        makeContext().context,
      ),
    ).rejects.toThrow('gone');
  });

  it('shares one retry between the rejected play and the error event', async () => {
    const urls = streams();
    audio.play.mockImplementationOnce(() => {
      audio.onerror?.();
      return Promise.reject(new DOMException('', 'NotSupportedError'));
    });
    const { context } = makeContext();

    await createBandcampAdapter({ streamUrl: urls }).start({ album, track, position: 0 }, context);

    expect(urls).toHaveBeenCalledTimes(2);
    expect(context.onError).not.toHaveBeenCalled();
  });

  it.each(['NotAllowedError', 'AbortError'])('does not retry after %s', async (name) => {
    const urls = streams();
    audio.play.mockRejectedValueOnce(new DOMException('', name));

    await createBandcampAdapter({ streamUrl: urls })
      .start({ album, track, position: 0 }, makeContext().context)
      .catch(() => undefined);

    expect(urls).toHaveBeenCalledTimes(1);
  });

  it('stays silent when the track was replaced while the retry loaded', async () => {
    let current = true;
    const { context } = makeContext(() => current);
    let answer: (url: string) => void = () => undefined;
    const urls = vi
      .fn<(...args: [string, string, { refresh?: boolean }?]) => Promise<string>>()
      .mockResolvedValueOnce('https://bcbits.com/first')
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await createBandcampAdapter({ streamUrl: urls }).start({ album, track, position: 0 }, context);

    audio.onerror?.();
    current = false;
    answer('https://bcbits.com/late');
    await Promise.resolve();

    expect(audio.src).toBe('https://bcbits.com/first');
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(context.onError).not.toHaveBeenCalled();
  });

  it('ignores an error event of a superseded start', async () => {
    let current = true;
    const urls = streams();
    await createBandcampAdapter({ streamUrl: urls }).start(
      { album, track, position: 0 },
      makeContext(() => current).context,
    );

    current = false;
    audio.onerror?.();

    expect(urls).toHaveBeenCalledTimes(1);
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
