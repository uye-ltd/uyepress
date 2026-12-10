const STORAGE_KEY = 'uyepress:stale-chunk-reload';
// A second failure inside this window means the reload did not help; let RouteError show it.
const RELOAD_WINDOW_MS = 30_000;

interface StaleChunkReloadOptions {
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  reload?: () => void;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  now?: () => number;
}

/**
 * After a redeploy the old hashed chunks are gone, so a lazy route in an open tab fails
 * and Vite fires `vite:preloadError`. Reload once to pick up the new build. The event is
 * left alone (no preventDefault), so a failure that survives the reload still rejects the
 * import and reaches RouteError. TanStack's `lazyRouteComponent` has its own reload for
 * "module not found" messages, keyed per message in sessionStorage; it is also bounded to
 * one reload, so the two cannot loop.
 */
export function reloadOnStaleChunk({
  target = window,
  reload = () => {
    window.location.reload();
  },
  storage,
  now = Date.now,
}: StaleChunkReloadOptions = {}): () => void {
  const handler = (): void => {
    try {
      const store = storage ?? sessionStorage;
      const last = Number(store.getItem(STORAGE_KEY));
      const time = now();
      if (Number.isFinite(last) && last > 0 && time - last < RELOAD_WINDOW_MS) {
        return;
      }
      store.setItem(STORAGE_KEY, String(time));
    } catch {
      // Without storage a loop cannot be ruled out, so do not reload.
      return;
    }
    reload();
  };
  target.addEventListener('vite:preloadError', handler);
  return () => {
    target.removeEventListener('vite:preloadError', handler);
  };
}
