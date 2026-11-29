import * as Notifications from 'expo-notifications';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

/** How often a screen that someone is waiting on asks the server again. */
export const LIVE_REFRESH_MS = 10_000;

/**
 * Keeps a screen current while it is being looked at.
 *
 * The merchant's order queue used to be read when its tab was opened and never
 * again: a shop with the app open on the counter saw a new order only if
 * someone pulled the list down, and an order nobody answers is cancelled after
 * ten minutes. The notification said an order had come in; the screen under it
 * did not.
 *
 * `refresh` runs:
 * - every `everyMs`, while the screen is the one in front and the app is open —
 *   a tab nobody is looking at, or a phone in a pocket, asks for nothing;
 * - at once when the app comes back to the foreground;
 * - at once when a notification arrives, since the server sends one for most
 *   things worth refreshing for. The timer is what the screen relies on; this
 *   only spares the wait.
 *
 * Never two at a time: a slow answer is waited for, not piled onto. It does not
 * run when the screen is first shown — every screen that uses this already
 * loads then.
 *
 * A timer, not a live connection, on purpose: at the size this platform starts
 * at it costs a few requests a minute, and it has none of a socket's failure
 * modes on a phone that keeps changing networks.
 */
export function useLiveRefresh(
  refresh: () => Promise<unknown> | void,
  { enabled = true, everyMs = LIVE_REFRESH_MS }: { enabled?: boolean; everyMs?: number } = {}
): void {
  // The latest `refresh`, so a new closure every render does not restart the timer.
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  }, [refresh]);

  const running = useRef(false);
  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      await latest.current();
    } catch {
      // A refresh that failed leaves the screen as it was; the next one tries again.
    } finally {
      running.current = false;
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!enabled) return;

      const timer = setInterval(() => {
        if (AppState.currentState === 'active') void run();
      }, everyMs);
      const appState = AppState.addEventListener('change', (state) => {
        if (state === 'active') void run();
      });
      // Not on the web build, which has no push to listen for.
      const push = Platform.OS === 'web' ? null : Notifications.addNotificationReceivedListener(() => void run());

      return () => {
        clearInterval(timer);
        appState.remove();
        push?.remove();
      };
    }, [enabled, everyMs, run])
  );
}
