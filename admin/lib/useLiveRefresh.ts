'use client';
import { useEffect, useRef } from 'react';

/** How often a page that someone is waiting on asks the server again. */
export const LIVE_REFRESH_MS = 10_000;

/**
 * Keeps a page current while it is open.
 *
 * `refresh` runs every `everyMs` while the tab is the visible one, at once when
 * the tab becomes visible again, and at once when one of `events` is fired on
 * `window` — the way one part of the portal tells the others that something
 * moved (`ORDERS_CHANGED`). A hidden tab asks for nothing here: whatever has
 * to reach a merchant who is looking elsewhere is `NewOrderWatch`'s job.
 *
 * Never two at a time, and not when the page first loads — every page that
 * uses this already reads then. A timer rather than a live connection: it
 * costs a few requests a minute per open page.
 */
export function useLiveRefresh(
  refresh: () => Promise<unknown> | void,
  { enabled = true, everyMs = LIVE_REFRESH_MS, events = [] }: { enabled?: boolean; everyMs?: number; events?: string[] } = {}
): void {
  const latest = useRef(refresh);
  latest.current = refresh;
  const eventsKey = events.join(' ');

  useEffect(() => {
    if (!enabled) return;
    let running = false;
    const run = async () => {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      try {
        await latest.current();
      } catch {
        // A refresh that failed leaves the page as it was; the next one tries again.
      } finally {
        running = false;
      }
    };

    const timer = setInterval(run, everyMs);
    document.addEventListener('visibilitychange', run);
    const names = eventsKey ? eventsKey.split(' ') : [];
    for (const name of names) window.addEventListener(name, run);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
      for (const name of names) window.removeEventListener(name, run);
    };
  }, [enabled, everyMs, eventsKey]);
}
