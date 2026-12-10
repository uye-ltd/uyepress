import { vi } from 'vitest';

import type {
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
  };
  return {
    adapter,
    starts,
    state,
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
