import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadSpotifySdk } from '@/entities/playback/lib/spotify-sdk';

const appended: HTMLScriptElement[] = [];

/** Keeps happy-dom from fetching the script. */
function holdScripts(): void {
  vi.spyOn(document.body, 'append').mockImplementation((node) => {
    appended.push(node as HTMLScriptElement);
  });
}
afterEach(() => {
  appended.length = 0;
  delete window.Spotify;
  vi.useRealTimers();
});

describe('loadSpotifySdk', () => {
  it('loads the script once', async () => {
    holdScripts();
    const sdk = {} as unknown as NonNullable<Window['Spotify']>;
    const first = loadSpotifySdk();
    const second = loadSpotifySdk();
    window.Spotify = sdk;
    window.onSpotifyWebPlaybackSDKReady?.();

    await expect(Promise.all([first, second])).resolves.toEqual([sdk, sdk]);
    await expect(loadSpotifySdk()).resolves.toBe(sdk);
    expect(appended.map(({ src }) => src)).toEqual(['https://sdk.scdn.co/spotify-player.js']);
  });

  it('can be tried again after a failure', async () => {
    vi.useFakeTimers();
    holdScripts();
    const failed = loadSpotifySdk();
    appended[0]?.onerror?.(new Event('error'));
    await expect(failed).rejects.toThrow(/did not load/);

    const slow = loadSpotifySdk();
    slow.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(slow).rejects.toThrow(/did not load/);

    const empty = loadSpotifySdk();
    window.onSpotifyWebPlaybackSDKReady?.();
    await expect(empty).rejects.toThrow(/did not load/);
    expect(appended).toHaveLength(3);
  });
});
