import { describe, expect, it, vi } from 'vitest';

import type {
  Album,
  AlbumService,
  PlaybackAdapter,
  PlaybackRequest,
  PlaybackSession,
  StartContext,
} from '@/entities/playback';

/** A start that reached a fake adapter. */
export interface FakeStart {
  readonly request: PlaybackRequest;
  readonly context: StartContext;
  readonly session: PlaybackSession;
}

/** Adapter that plays in silence: it plays at once, unless `hold` keeps every start waiting. */
export function createFakePlaybackAdapter(service: AlbumService = 'bandcamp') {
  const starts: FakeStart[] = [];
  const release = vi.fn<() => void>();
  const state = { hold: Promise.resolve() as Promise<unknown> };
  const adapter: PlaybackAdapter = {
    service,
    start: async (request, context) => {
      const report = (playing: boolean, position = 0): void => {
        context.onProgress({ playing, position, duration: request.track.duration_seconds });
      };
      const session: PlaybackSession = {
        setPlaying: vi.fn((playing: boolean) => {
          report(playing);
          return Promise.resolve();
        }),
        seek: vi.fn(() => Promise.resolve()),
        stop: vi.fn(),
      };
      starts.push({ request, context, session });
      await state.hold;
      context.attach(session);
      report(true, request.position);
    },
    release,
  };
  return {
    adapter,
    starts,
    state,
    release,
    /** The most recent start; throws before the first one. */
    last: (): FakeStart => {
      const start = starts.at(-1);
      if (start === undefined) {
        throw new Error('Nothing has started');
      }
      return start;
    },
    /** Titles of the started tracks, in order. */
    titles: (): string[] => starts.map(({ request }) => request.track.title),
  };
}

/** Start context that records the sessions and reports. */
export function makeContext(isCurrent: () => boolean = () => true) {
  const sessions: PlaybackSession[] = [];
  const context = {
    current: isCurrent,
    attach: (session: PlaybackSession) => {
      sessions.push(session);
    },
    onProgress: vi.fn<StartContext['onProgress']>(),
    onTrack: vi.fn<StartContext['onTrack']>(),
    onEnd: vi.fn<StartContext['onEnd']>(),
    onError: vi.fn<StartContext['onError']>(),
  } satisfies StartContext;
  return { context, sessions };
}

/** Behavior every `PlaybackAdapter` shares, over a service in the test's control. */
export function describePlaybackAdapterContract(
  name: string,
  create: () => {
    readonly adapter: PlaybackAdapter;
    readonly album: Album;
    readonly isPlaying: () => boolean;
    /** Makes the service refuse the next start. */
    readonly refuse: () => void;
  },
): void {
  const setUp = (isCurrent?: () => boolean) => {
    const harness = create();
    const started = makeContext(isCurrent);
    const start = (): Promise<void> => {
      const track = harness.album.tracks[0];
      if (track === undefined) {
        throw new Error('The album has no tracks');
      }
      return harness.adapter.start({ album: harness.album, track, position: 0 }, started.context);
    };
    return { ...harness, ...started, start };
  };

  describe(`${name} satisfies the PlaybackAdapter contract`, () => {
    it('hands over a session and reports that the track plays', async () => {
      const { adapter, album, start, sessions, context, isPlaying } = setUp();
      await start();

      await vi.waitFor(() => {
        expect(context.onProgress).toHaveBeenCalledWith(expect.objectContaining({ playing: true }));
      });
      expect(adapter.service).toBe(album.service);
      expect(sessions).toHaveLength(1);
      expect(isPlaying()).toBe(true);
    });

    it('reports a pause, and is silent after a stop', async () => {
      const { start, sessions, context, isPlaying } = setUp();
      await start();
      await sessions[0]?.setPlaying(false);
      expect(context.onProgress).toHaveBeenLastCalledWith(
        expect.objectContaining({ playing: false }),
      );
      expect(isPlaying()).toBe(false);
      await sessions[0]?.setPlaying(true);
      expect(isPlaying()).toBe(true);

      sessions[0]?.stop();

      expect(isPlaying()).toBe(false);
      expect(context.onEnd).not.toHaveBeenCalled();
      expect(context.onError).not.toHaveBeenCalled();
    });

    it('does not play once superseded', async () => {
      const { start, sessions, isPlaying } = setUp(() => false);
      await start();

      expect(sessions).toEqual([]);
      expect(isPlaying()).toBe(false);
    });

    it('rejects a start the service refuses, and starts again', async () => {
      const { refuse, start, isPlaying } = setUp();
      refuse();
      await expect(start()).rejects.toThrow();

      await start();

      expect(isPlaying()).toBe(true);
    });

    it('starts again after a release', async () => {
      const { adapter, start, sessions, isPlaying } = setUp();
      await start();
      sessions[0]?.stop();
      adapter.release();

      await start();

      expect(isPlaying()).toBe(true);
    });
  });
}
