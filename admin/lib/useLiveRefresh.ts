'use client';
import { useEffect, useRef } from 'react';

/** How often a page that someone is waiting on asks the server again. */
export const LIVE_REFRESH_MS = 10_000;

/**
 * The back office's pace. Slower than a merchant's, on purpose: an order a shop
 * has not answered is cancelled in minutes, while what staff watch — a queue of
 * files, a dispute, an order nobody is carrying — is worked over a longer
 * time, and the lists here are heavier reads. Two a minute per open page.
 */
export const STAFF_REFRESH_MS = 30_000;

/**
 * Keeps a page current while it is open.
 *
 * `refresh` runs every `everyMs` while the tab is the visible one, at once when
 * the tab becomes visible again, and at once when one of `events` is fired on
 * `window` — the way one part of the portal tells the others that something
 * moved (`ORDERS_CHANGED`). A hidden tab asks for nothing here: whatever has
 * to reach a merchant who is looking elsewhere is `NewOrderWatch`'s job.
 *
 * `everyMs: 0` leaves the clock out: for a page that something else already
 * watches for, and that only has to read again when told. The merchant's
 * order pages are that — `NewOrderWatch` asks the cheap question for all of
 * them and fires the event when the answer moves.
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

    const timer = everyMs > 0 ? setInterval(run, everyMs) : null;
    document.addEventListener('visibilitychange', run);
    const names = eventsKey ? eventsKey.split(' ') : [];
    for (const name of names) window.addEventListener(name, run);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
      for (const name of names) window.removeEventListener(name, run);
    };
  }, [enabled, everyMs, eventsKey]);
}
