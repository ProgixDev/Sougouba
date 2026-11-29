import * as Location from 'expo-location';
import { Platform } from 'react-native';

import { couriersApi } from '@/data/api';
import { useDispatchStore } from '@/store/useDispatchStore';

/**
 * A courier's position during a run, sent whether or not the app is in front.
 *
 * The shopper's map shows where the courier is, and the position came from a
 * timer in the missions screen — which stops the moment the courier opens a
 * navigation app, which is what a courier does the moment a run starts. The
 * map froze at the shop's door for most of every delivery.
 *
 * This asks the phone for location updates through a background task for the
 * length of a run, and sends each (no more than one every `PING_MS`) to the
 * same route the timer used.
 *
 * **Started by the courier, visible while it runs, and no wider permission.**
 * It is started when a run is — with the app in front — and stopped when the
 * run ends. Android shows a permanent notification for as long as it runs (a
 * foreground service); the iPhone shows its blue location indicator. Started
 * this way, neither platform needs the "always" permission: the one the
 * courier already gave, "while using the app", covers it. (`expo-location`
 * checks only that one for a task started as a foreground service — see
 * `startLocationUpdatesAsync` in its native code, both platforms.) It needs
 * `location` in the iPhone's background modes and the foreground-service
 * permission on Android, both set in `app.config.ts`.
 *
 * It ends by itself if the courier closes the app: a courier who swipes the app
 * away is not followed.
 *
 * **An app build from before this was added has no task manager in it**, and
 * importing `expo-task-manager` there throws at launch. So it is required
 * inside a `try`, and everything here answers "not running" on such a build —
 * the missions screen then keeps its timer, as before. The same on the web.
 *
 * The task is defined here, at the top of the module, and the module is
 * imported by the root layout: a task has to exist before any screen does.
 */

/** The name the phone keeps the task under. Changing it orphans a task already registered on a phone. */
export const RUN_TRACKING_TASK = 'sougouba-run-position';

/** At most one position sent in this long — the shopper's map redraws at this rate, and the API is budgeted for it. */
const PING_MS = 5_000;

type TaskManagerModule = typeof import('expo-task-manager');

let taskManager: TaskManagerModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  taskManager = Platform.OS === 'web' ? null : (require('expo-task-manager') as TaskManagerModule);
} catch {
  taskManager = null;
}

let lastSentAt = 0;

taskManager?.defineTask<{ locations?: Location.LocationObject[] }>(RUN_TRACKING_TASK, async ({ data, error }) => {
  if (error) return;

  const orderId = useDispatchStore.getState().activeOrderId;
  if (!orderId) {
    // The run is over — or the stop lost a race with the start. Nobody is
    // waiting for this position: stop asking the phone for it.
    await stopRunTracking();
    return;
  }

  const fixes = data?.locations ?? [];
  const latest = fixes[fixes.length - 1];
  if (!latest) return;

  const now = Date.now();
  if (now - lastSentAt < PING_MS) return;
  lastSentAt = now;

  // A position that did not get through is replaced by the next one; nothing to retry.
  await couriersApi
    .pingLocation(orderId, { lat: latest.coords.latitude, lng: latest.coords.longitude })
    .catch(() => undefined);
});

/**
 * Start following the run in progress. True when the phone is now sending
 * positions through the task — in front or not — and the caller has nothing
 * more to do. False when it could not be started: an older app build, the web,
 * or a courier who has not allowed their position. The caller then sends
 * positions itself while the app is open, which is all there was before.
 *
 * Must be called with the app in front: Android refuses to start a foreground
 * service from the background.
 */
export async function startRunTracking(notification: { title: string; body: string }): Promise<boolean> {
  if (!taskManager) return false;
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) return false;
    if (await Location.hasStartedLocationUpdatesAsync(RUN_TRACKING_TASK)) return true;

    await Location.startLocationUpdatesAsync(RUN_TRACKING_TASK, {
      // A street, not a neighbourhood: this is drawn on a map someone is watching.
      accuracy: Location.Accuracy.High,
      // By the clock rather than by distance, so a courier stopped at a light
      // or at the door is still "here, now" on the shopper's map.
      timeInterval: PING_MS,
      distanceInterval: 0,
      // In the background, let the phone hand over a batch every few seconds rather than wake the app for each fix.
      deferredUpdatesInterval: PING_MS,
      // iPhone: keep going at a stop, say what kind of movement this is, and show the blue indicator.
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.OtherNavigation,
      showsBackgroundLocationIndicator: true,
      // Android: the notification that says, for as long as it runs, that the position is being shared.
      foregroundService: {
        notificationTitle: notification.title,
        notificationBody: notification.body,
        notificationColor: '#1C5439',
        killServiceOnDestroy: true,
      },
    });
    return true;
  } catch {
    // No background mode in this build, no task manager, a service the system
    // refused to start: whichever it was, the timer is still there.
    return false;
  }
}

/** Stop following. Safe to call when nothing is running, and on a build that never could. */
export async function stopRunTracking(): Promise<void> {
  if (!taskManager) return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(RUN_TRACKING_TASK)) {
      await Location.stopLocationUpdatesAsync(RUN_TRACKING_TASK);
    }
  } catch {
    // Nothing to stop.
  }
}
