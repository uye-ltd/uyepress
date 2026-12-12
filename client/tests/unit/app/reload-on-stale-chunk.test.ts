import { describe, expect, it, vi } from 'vitest';

import { reloadOnStaleChunk } from '@/app/reload-on-stale-chunk';

function setup(storage: Pick<Storage, 'getItem' | 'setItem'>) {
  const target = new EventTarget();
  const reload = vi.fn();
  let time = 1_000_000;
  const stop = reloadOnStaleChunk({
    target: target as unknown as Window,
    reload,
    storage,
    now: () => time,
  });
  return {
    reload,
    stop,
    fire: () => target.dispatchEvent(new Event('vite:preloadError')),
    advance: (ms: number) => {
      time += ms;
    },
  };
}

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

describe('reloadOnStaleChunk', () => {
  it('reloads once and ignores a second failure soon after', () => {
    const { reload, fire, advance } = setup(memoryStorage());
    fire();
    expect(reload).toHaveBeenCalledTimes(1);
    advance(5_000);
    fire();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads again after the guard window has passed', () => {
    const { reload, fire, advance } = setup(memoryStorage());
    fire();
    advance(60_000);
    fire();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does not throw or reload when storage fails', () => {
    const { reload, fire } = setup({
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    });
    expect(fire).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
  });

  it('stops listening once disposed', () => {
    const { reload, fire, stop } = setup(memoryStorage());
    stop();
    fire();
    expect(reload).not.toHaveBeenCalled();
  });
});
