import type { PlaybackAdapter } from '../model/playback-adapter';
import { PlaybackError } from '../model/playback-error';
import type { AlbumRepository } from '../model/repository';

const STREAM_FAILED = 'Bandcamp could not play this track. Try again.';
const BLOCKED = 'The browser blocked playback. Press Play to start.';

/** Plays `audio`; a pause or another source during the start is not a failure. */
async function play(audio: HTMLAudioElement): Promise<void> {
  try {
    await audio.play();
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name !== 'AbortError') {
      throw new PlaybackError(name === 'NotAllowedError' ? BLOCKED : STREAM_FAILED, {
        cause: error,
      });
    }
  }
}

/** Creates an adapter that plays Bandcamp streams in one audio element. */
export function createBandcampAdapter(albums: Pick<AlbumRepository, 'streamUrl'>): PlaybackAdapter {
  let element: HTMLAudioElement | null = null;
  return {
    service: 'bandcamp',
    start: async ({ album, track, position }, { current, attach, onProgress, onEnd, onError }) => {
      const audio = (element ??= new Audio());
      // Safari lets an element play after a wait only if it was loaded in the click itself.
      audio.load();
      const url = await albums.streamUrl(album.url, track.id);
      if (!current()) {
        return;
      }
      const report = (): void => {
        onProgress({
          playing: !audio.paused,
          position: audio.currentTime,
          duration: Number.isFinite(audio.duration) ? audio.duration : track.duration_seconds,
        });
      };
      audio.src = url;
      if (position > 0) {
        audio.currentTime = position;
      }
      audio.onplaying = audio.onpause = audio.ontimeupdate = report;
      audio.onended = onEnd;
      audio.onerror = () => {
        onError(new PlaybackError(STREAM_FAILED));
      };
      attach({
        setPlaying: async (playing) => {
          if (playing) {
            await play(audio);
          } else {
            audio.pause();
          }
        },
        seek: (seconds) => {
          audio.currentTime = seconds;
          return Promise.resolve();
        },
        stop: () => {
          audio.onplaying = audio.onpause = audio.ontimeupdate = null;
          audio.onended = audio.onerror = null;
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
        },
      });
      await play(audio);
    },
    release: () => {
      element = null;
    },
  };
}
