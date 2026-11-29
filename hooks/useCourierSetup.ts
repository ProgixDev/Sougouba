import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { useCourierPayouts } from '@/hooks/useCourierPayouts';
import { syncPushRegistration } from '@/lib/push';

export type CourierSetupStepKey = 'payouts' | 'photo' | 'notifications' | 'location';

export interface CourierSetupStep {
  key: CourierSetupStepKey;
  done: boolean;
  /**
   * The phone will not ask again: the permission was refused, and only its
   * Settings can give it back. The row says so, and opens them.
   */
  blocked: boolean;
}

export interface CourierSetup {
  /**
   * What a courier needs before a first run can reach them and be paid, in
   * the order to do it. Null while the answers are being read, and again once
   * every step is done — either way there is nothing to show.
   */
  steps: CourierSetupStep[] | null;
  /** Asks the phone for the permission, or opens Settings when it no longer will. */
  allow: (key: 'notifications' | 'location') => Promise<void>;
  /** Opens Stripe's form for the payout account, then waits for Stripe's answer. */
  setUpPayouts: () => Promise<void>;
  settingUpPayouts: boolean;
  /** Why the form could not be opened, worded for the courier. */
  payoutError: string | null;
  /**
   * What stands between this courier and a shift, as far as their payout
   * account goes: nothing (null), a form to fill in (`setup`), or Stripe still
   * verifying a form that is filled in (`review`). Only while an account is
   * required. Asks Stripe again before answering — see `check` in
   * `useCourierPayouts` — and answers null when Stripe cannot be asked: the
   * server is the one that refuses, and it will.
   */
  shiftBlocker: () => Promise<'setup' | 'review' | null>;
  reload: () => Promise<void>;
}

interface Permission {
  granted: boolean;
  canAskAgain: boolean;
}

/**
 * What is still missing from a courier an administrator has just approved.
 *
 * Approval opens the map and says nothing else. Three things then decide
 * whether the job works at all, and none of them was mentioned: a payout
 * account, or what is earned cannot be paid; notifications, or an offer —
 * which lasts seconds — rings nowhere; and the phone's position, without which
 * the courier cannot go on shift. The merchant's counterpart is `useShopSetup`.
 *
 * A fourth is about the customer rather than the courier: a portrait, so that
 * whoever opens the door knows the face. A file sent from the current form
 * already has one; it is asked for here of the couriers who registered before
 * the form did (`hasPhoto`, read off the file by the screen).
 *
 * The payout account is `useCourierPayouts`, the same hook the Profile tab
 * reads: this is a second place to start Stripe's form from, not a second
 * account of where it stands. It first sent the courier to the Profile tab,
 * where the form opens from one quiet line among five — they landed on a
 * screen that looked like it had nothing to do with what they had tapped.
 *
 * The two permissions are the phone's to answer and cost nothing to ask, so
 * they are read again on every return to the screen and every return to the
 * app — a courier sent to Settings comes back with the row ticked.
 *
 * `active` is false until the file is approved: the API refuses to open a
 * payout account for one an administrator may still reject.
 */
export function useCourierSetup(active: boolean, hasPhoto: boolean): CourierSetup {
  const payouts = useCourierPayouts(active);
  const [notifications, setNotifications] = useState<Permission | null>(null);
  const [location, setLocation] = useState<Permission | null>(null);

  // The form is filled in: what is left is Stripe's check, not the courier's step.
  const payoutsDone = payouts.state === 'review' || payouts.state === 'active';
  const { reload: reloadPayouts, settingUp } = payouts;

  const reload = useCallback(async () => {
    if (!active) return;
    await Promise.all([
      // Not asked about again once it is done: it does not come undone. And not
      // while Stripe's form is open or its answer awaited — closing the form
      // brings the app back to the foreground, and a second read made at that
      // moment would overwrite the one that is waiting for Stripe to catch up.
      payoutsDone || settingUp ? undefined : reloadPayouts(),
      Notifications.getPermissionsAsync().then(
        ({ granted, canAskAgain }) => setNotifications({ granted, canAskAgain }),
        // Unreadable is treated as granted: a row nobody can act on helps no one.
        () => setNotifications({ granted: true, canAskAgain: false })
      ),
      Location.getForegroundPermissionsAsync().then(
        ({ granted, canAskAgain }) => setLocation({ granted, canAskAgain }),
        () => setLocation({ granted: true, canAskAgain: false })
      ),
    ]);
  }, [active, payoutsDone, settingUp, reloadPayouts]);

  // On every return to the screen: the payout account can also be set up from the Profile tab.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload])
  );

  // And on every return to the app: a permission the phone no longer asks
  // about is changed in Settings, which is somewhere else entirely.
  useEffect(() => {
    const watching = AppState.addEventListener('change', (state) => {
      if (state === 'active') void reload();
    });
    return () => watching.remove();
  }, [reload]);

  const allow = useCallback(
    async (key: 'notifications' | 'location') => {
      const current =
        key === 'notifications' ? await Notifications.getPermissionsAsync() : await Location.getForegroundPermissionsAsync();
      if (current.granted) {
        // Nothing to ask; the row was simply behind.
      } else if (!current.canAskAgain) {
        await Linking.openSettings();
      } else if (key === 'notifications') {
        // Asks, and registers this phone for the account in the same move —
        // a permission granted here would otherwise reach the server only at
        // the next sign-in.
        await syncPushRegistration();
      } else {
        await Location.requestForegroundPermissionsAsync();
      }
      await reload();
    },
    [reload]
  );

  const steps = useMemo(() => {
    if (!active || payouts.state === 'loading' || !notifications || !location) return null;
    const permission = (key: 'notifications' | 'location', answer: Permission): CourierSetupStep => ({
      key,
      done: answer.granted,
      blocked: !answer.granted && !answer.canAskAgain,
    });
    const list: CourierSetupStep[] = [
      // Left out when Stripe could not be asked, rather than guessed — sending
      // a courier to a form that cannot open is worse than not mentioning it.
      ...(payouts.state === 'unavailable' ? [] : [{ key: 'payouts' as const, done: payoutsDone, blocked: false }]),
      { key: 'photo', done: hasPhoto, blocked: false },
      permission('notifications', notifications),
      permission('location', location),
    ];
    return list.every((step) => step.done) ? null : list;
  }, [active, payouts.state, payoutsDone, hasPhoto, notifications, location]);

  const { required: payoutRequired, state: payoutState, check: checkPayouts } = payouts;
  const shiftBlocker = useCallback(async (): Promise<'setup' | 'review' | null> => {
    if (!payoutRequired || payoutState === 'active') return null;
    // Asked again before refusing: Stripe may have finished verifying since
    // this was last read, and asking is what tells the server so too.
    const found = await checkPayouts();
    return found === 'setup' || found === 'review' ? found : null;
  }, [payoutRequired, payoutState, checkPayouts]);

  return {
    steps,
    allow,
    setUpPayouts: payouts.setUp,
    settingUpPayouts: payouts.settingUp,
    payoutError: payouts.error,
    shiftBlocker,
    reload,
  };
}
