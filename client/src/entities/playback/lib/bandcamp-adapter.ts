import type { PlaybackAdapter } from '../model/playback-adapter';
import { PlaybackError } from '../model/playback-error';
import type { AlbumRepository } from '../model/repository';

const STREAM_FAILED = 'Bandcamp could not play this track. Try again.';
const BLOCKED = 'The browser blocked playback. Press Play to start.';

/** The stream did not load or play, as opposed to the browser refusing to start it. */
class StreamError extends PlaybackError {}

/** Plays `audio`; a pause or another source during the start is not a failure. */
async function play(audio: HTMLAudioElement): Promise<void> {
  try {
    await audio.play();
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotAllowedError') {
      throw new PlaybackError(BLOCKED, { cause: error });
    }
    if (name !== 'AbortError') {
      throw new StreamError(STREAM_FAILED, { cause: error });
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
      // Where the track was last heard, for a retry after a failure that resets the element.
      let heard = position;
      const report = (): void => {
        heard = audio.currentTime;
        onProgress({
          playing: !audio.paused,
          position: audio.currentTime,
          duration: Number.isFinite(audio.duration) ? audio.duration : track.duration_seconds,
        });
      };
      const open = (source: string, at: number): void => {
        audio.src = source;
        if (at > 0) {
          audio.currentTime = at;
        }
      };
      // A stream URL can expire or be revoked, so a failure gets one retry on a new URL.
      let recovery: Promise<void> | undefined;
      let recovered = false;
      const retry = async (): Promise<void> => {
        const at = audio.currentTime > 0 ? audio.currentTime : heard;
        const fresh = await albums.streamUrl(album.url, track.id, { refresh: true });
        if (current()) {
          open(fresh, at);
          await play(audio);
        }
      };
      /** Retries once; another failure after that, or while retrying, shares the outcome. */
      const recover = (failure: PlaybackError): Promise<void> => {
        if (recovery === undefined) {
          recovery = retry().then(() => {
            recovered = true;
          });
          return recovery;
        }
        return recovered ? Promise.reject(failure) : recovery;
      };

      open(url, position);
      audio.onplaying = audio.onpause = audio.ontimeupdate = report;
      audio.onended = onEnd;
      audio.onerror = () => {
        if (current()) {
          recover(new StreamError(STREAM_FAILED)).catch(onError);
        }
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
      try {
        await play(audio);
      } catch (error) {
        if (!(error instanceof StreamError) || !current()) {
          throw error;
        }
        await recover(error);
      }
    },
    release: () => {
      element = null;
    },
  };
}
