import { useEffect, useRef } from 'react';

interface UsePageResumeRefreshOptions {
  /** Whether resume listeners should actively invoke the callback. */
  enabled?: boolean;
  /** Minimum delay between background refreshes to avoid request storms. */
  minIntervalMs?: number;
}

/**
 * Triggers a silent refresh whenever the user returns to a minimized/suspended tab,
 * restores the page from browser bfcache, refocuses the window, or reconnects online.
 */
export function usePageResumeRefresh(
  onResume: () => void | Promise<void>,
  options: UsePageResumeRefreshOptions = {}
): void {
  const { enabled = true, minIntervalMs = 2000 } = options;
  const callbackRef = useRef(onResume);
  const lastRunRef = useRef<number>(Date.now());
  const inFlightRef = useRef<boolean>(false);

  useEffect(() => {
    callbackRef.current = onResume;
  }, [onResume]);

  useEffect(() => {
    if (!enabled) return;

    const trigger = (bypassMinInterval = false) => {
      if (document.visibilityState === 'hidden') return;
      if (inFlightRef.current) return;

      const now = Date.now();
      const threshold = bypassMinInterval ? Math.min(minIntervalMs, 1000) : minIntervalMs;
      if (now - lastRunRef.current < threshold) return;

      lastRunRef.current = now;
      inFlightRef.current = true;
      try {
        const result = callbackRef.current();
        if (result && typeof (result as Promise<void>).finally === 'function') {
          (result as Promise<void>).finally(() => {
            inFlightRef.current = false;
          });
        } else {
          inFlightRef.current = false;
        }
      } catch {
        inFlightRef.current = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        trigger(false);
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      // event.persisted === true means the browser restored this tab from bfcache
      if (event.persisted) {
        trigger(true);
      }
    };

    const handleFocus = () => {
      trigger(false);
    };

    const handleOnline = () => {
      trigger(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, [enabled, minIntervalMs]);
}
