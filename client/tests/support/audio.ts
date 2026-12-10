import { vi } from 'vitest';

/** Stand-in for the browser's audio element. */
export class FakeAudio {
  src = '';
  currentTime = 0;
  duration = Number.NaN;
  paused = true;
  onplaying: (() => void) | null = null;
  onpause: (() => void) | null = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  load = vi.fn<() => void>();
  play = vi.fn((): Promise<void> => {
    this.paused = false;
    this.onplaying?.();
    return Promise.resolve();
  });
  pause = vi.fn<() => void>(() => {
    this.paused = true;
    this.onpause?.();
  });
  removeAttribute = vi.fn<() => void>(() => {
    this.src = '';
  });
}
