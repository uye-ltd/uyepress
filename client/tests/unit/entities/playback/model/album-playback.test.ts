import { describe, expect, it, vi } from 'vitest';

import { createAlbumPlayback } from '@/entities/playback';
import { makeAlbum } from '@tests/support/album';
import { createFakePlaybackAdapter } from '@tests/support/playback';

const album = makeAlbum();

/** Lets started adapters reach their reports. */
const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve);
  });

function setUp() {
  const fake = createFakePlaybackAdapter();
  const playback = createAlbumPlayback([fake.adapter]);
  return { fake, playback, state: () => playback.state.getState() };
}

describe('createAlbumPlayback', () => {
  it('starts the first playable track, pauses it, and resumes it', async () => {
    const { fake, playback, state } = setUp();

    playback.toggle(album);
    expect(state()).toMatchObject({ status: 'starting', trackId: 'bandcamp-1', duration: 100 });
    await settle();
    expect(state().status).toBe('playing');

    playback.toggle(album);
    expect(state().status).toBe('paused');
    playback.play(album, 'bandcamp-1');
    expect(state().status).toBe('playing');
    expect(fake.titles()).toEqual(['One']);
  });

  it('skips an unplayable track both ways and ignores a step past the ends', async () => {
    const { fake, playback } = setUp();
    playback.toggle(album);
    playback.skip(album, 1);
    playback.skip(album, -1);
    playback.skip(album, -1);
    playback.play(album, 'bandcamp-2');
    await settle();

    expect(fake.titles()).toEqual(['One', 'Three', 'One']);
  });

  it('continues through the album and stops after the last track', async () => {
    const { fake, playback, state } = setUp();
    playback.play(album, 'bandcamp-3');
    await settle();

    fake.last().context.onEnd();
    await settle();
    expect(fake.titles()).toEqual(['Three', 'Four']);

    fake.last().context.onEnd();
    await settle();
    expect(state()).toMatchObject({ status: 'stopped', position: 0, trackId: 'bandcamp-4' });
    expect(fake.last().session.stop).toHaveBeenCalledOnce();
    expect(fake.starts).toHaveLength(2);
  });

  it('never plays a start that another one superseded', async () => {
    const { fake, playback, state } = setUp();
    let release = (): void => undefined;
    fake.state.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    playback.play(album, 'bandcamp-1');
    playback.play(album, 'bandcamp-3');
    expect(fake.starts[0]?.context.current()).toBe(false);
    release();
    await settle();

    expect(fake.starts[0]?.session.stop).toHaveBeenCalledOnce();
    expect(fake.starts[1]?.session.stop).not.toHaveBeenCalled();
    fake.starts[0]?.context.onProgress({ playing: false, position: 50, duration: 1 });
    fake.starts[0]?.context.onError(new Error('late'));
    expect(state()).toMatchObject({ status: 'playing', trackId: 'bandcamp-3', error: null });
  });

  it('cancels a pending start when toggled or stopped', async () => {
    for (const cancel of ['toggle', 'stop'] as const) {
      const { fake, playback, state } = setUp();
      playback.play(album, 'bandcamp-1');
      playback[cancel](album);
      await settle();

      expect(state().status).toBe('stopped');
      expect(fake.last().session.stop).toHaveBeenCalledOnce();
    }
  });

  it('ignores the failure of a superseded start', async () => {
    const { fake, playback, state } = setUp();
    fake.state.hold = Promise.reject(new Error('gone'));
    playback.play(album, 'bandcamp-1');
    playback.stop();
    await settle();

    expect(state().error).toBeNull();
  });

  it('keeps the position after a failure, so that a retry resumes', async () => {
    const { fake, playback, state } = setUp();
    playback.play(album, 'bandcamp-1');
    await settle();
    playback.seek(album, 42);
    const error = new Error('expired');
    fake.last().context.onError(error);

    expect(state()).toMatchObject({ status: 'stopped', error, position: 42 });
    playback.toggle(album);
    expect(state()).toMatchObject({ status: 'starting', error: null });
    expect(fake.last().request.position).toBe(42);
  });

  it('reports a command the service rejects', async () => {
    const { fake, playback, state } = setUp();
    playback.play(album, 'bandcamp-1');
    await settle();
    const error = new Error('lost');
    vi.mocked(fake.last().session.seek).mockRejectedValue(error);
    playback.seek(album, 5);
    await settle();

    expect(state()).toMatchObject({ status: 'stopped', error });
  });

  it('seeks before the track starts and while it starts', async () => {
    const { fake, playback, state } = setUp();
    playback.seek(album, 30);
    expect(state()).toMatchObject({ trackId: 'bandcamp-1', position: 30, status: 'stopped' });
    playback.toggle(album);
    playback.seek(album, 60);
    await settle();

    expect(fake.last().request.position).toBe(30);
    expect(fake.last().session.seek).toHaveBeenCalledWith(60);
  });

  it('follows a service that moves on by itself', async () => {
    const { fake, playback, state } = setUp();
    playback.play(album, 'bandcamp-1');
    await settle();
    fake.last().context.onTrack('bandcamp-4');
    fake.last().context.onTrack('unknown');

    expect(state()).toMatchObject({ trackId: 'bandcamp-4', duration: 103, position: 0 });
    expect(fake.starts).toHaveLength(1);
  });

  it('does not play a service without an adapter or an album without tracks', () => {
    const { fake, playback, state } = setUp();
    expect(playback.signIn('spotify')).toBeUndefined();
    playback.toggle(makeAlbum('spotify'));
    expect(state()).toMatchObject({ status: 'stopped', error: expect.any(Error) });

    const empty = makeAlbum('bandcamp', { url: 'empty', tracks: [] });
    playback.stop();
    playback.toggle(empty);
    playback.skip(empty, 1);
    expect(fake.starts).toHaveLength(0);
  });

  it('frees the services when it is released', async () => {
    const { fake, playback, state } = setUp();
    playback.toggle(album);
    await settle();

    playback.release();

    expect(fake.last().session.stop).toHaveBeenCalledOnce();
    expect(fake.release).toHaveBeenCalledOnce();
    expect(state().album).toBeNull();
  });
});
