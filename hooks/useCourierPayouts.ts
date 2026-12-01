import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';

import { couriersApi } from '@/data/api';
import type { PayoutStatus } from '@/data/api/couriers';
import { ApiError } from '@/data/http';
import { useT } from '@/lib/i18n/useT';
import { askUntilChanged, finishedStripeForm } from '@/lib/payoutOnboarding';

/**
 * Where the courier's money is going, read as one of four states.
 *
 * - `unavailable` — the API could not ask Stripe (no key on this deploy, or the
 *   network). Said as such rather than as "à configurer", which would send a
 *   courier into a flow that cannot work.
 * - `setup` — never started, or started and abandoned on Stripe's form.
 * - `review` — the form is done and Stripe is still verifying.
 * - `active` — Stripe will pay the Friday transfer to their bank.
 */
export type PayoutState = 'loading' | 'unavailable' | 'setup' | 'review' | 'active';

export interface CourierPayouts {
  state: PayoutState;
  /**
   * True while a courier cannot go on shift without an active payout account
   * — an administrator's setting. False until read, and when it could not be:
   * the server refuses the shift itself, whatever this says.
   */
  required: boolean;
  /**
   * Asks Stripe again, and answers with what it found. For the moment a
   * courier goes on shift: an account Stripe was still verifying an hour ago
   * may be active now, and asking is also what tells the server so.
   */
  check: () => Promise<PayoutState>;
  /** Delivered and not yet paid — what the next transfer carries. Null until read. */
  pendingCad: number | null;
  pendingRuns: number;
  /** The part of it owed for runs a breakdown interrupted, paid for the distance done. 0 when none. */
  interruptedCad: number;
  /** The next transfer's day, `yyyy-mm-dd`, from the server. Null until read, or from a server that does not say. */
  nextPayoutOn: string | null;
  /** Opens Stripe's hosted onboarding, then re-reads the status when it closes. */
  setUp: () => Promise<void>;
  settingUp: boolean;
  /** Why the last `setUp` failed, worded for the courier. */
  error: string | null;
  reload: () => Promise<void>;
}

function toState(status: PayoutStatus): PayoutState {
  if (status.payoutsEnabled) return 'active';
  return status.onboarded ? 'review' : 'setup';
}

/**
 * The courier's payouts: the Stripe account the Friday transfer lands in, and
 * the amount waiting for it.
 *
 * The bank details themselves never pass through the app or the API — Stripe's
 * hosted form collects them, and what comes back is a status. That is why the
 * signup no longer asks for a transit and account number.
 *
 * `active` is false until the courier's file is approved: the API refuses to
 * open a Connect account for a file an administrator may still reject.
 */
export function useCourierPayouts(active: boolean): CourierPayouts {
  const t = useT();
  const [state, setState] = useState<PayoutState>('loading');
  const [required, setRequired] = useState(false);
  const [pending, setPending] = useState<{ cad: number; runs: number; nextOn: string | null; interruptedCad: number } | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Reads the account and what is owed, shows both, and says which state it found. */
  const refresh = useCallback(async (): Promise<PayoutState> => {
    // Read independently: a deploy with no Stripe key still knows what is owed.
    const [status, owed] = await Promise.allSettled([
      couriersApi.getPayoutStatus(),
      couriersApi.getPendingPayout(),
    ]);
    const next = status.status === 'fulfilled' ? toState(status.value) : 'unavailable';
    setState(next);
    if (status.status === 'fulfilled') setRequired(status.value.required === true);
    if (owed.status === 'fulfilled')
      setPending({ cad: owed.value.pendingCad, runs: owed.value.runCount, nextOn: owed.value.nextPayoutOn ?? null, interruptedCad: owed.value.interruptedCad ?? 0 });
    return next;
  }, []);

  const reload = useCallback(async () => {
    if (active) await refresh();
  }, [active, refresh]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const setUp = useCallback(async () => {
    if (settingUp) return;
    setError(null);
    setSettingUp(true);
    try {
      const url = await couriersApi.startPayoutOnboarding();
      // An auth session rather than a plain in-app browser: it closes by itself
      // when the API's return route redirects to `sougouba://payouts-return`.
      const result = await WebBrowser.openAuthSessionAsync(url, couriersApi.PAYOUT_RETURN_URL);
      // Whatever the browser reported — done, closed early, link expired —
      // Stripe is the one that knows how far the courier got.
      const found = await refresh();
      // …but it does not know at once: see the same lines in `useMerchantPayouts`.
      // A form Stripe itself sent the browser back from is `review`, and the
      // question is asked again until the answer moves.
      if (found === 'setup' && finishedStripeForm(result)) {
        setState('review');
        const settled = await askUntilChanged(
          () => couriersApi.getPayoutStatus().then(toState, () => 'unavailable' as const),
          'setup',
          () => !mounted.current
        );
        if (mounted.current) setState(settled);
      }
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : t('common.genericError'));
    } finally {
      setSettingUp(false);
    }
  }, [settingUp, refresh, t]);

  return {
    state,
    required,
    check: refresh,
    pendingCad: pending?.cad ?? null,
    pendingRuns: pending?.runs ?? 0,
    interruptedCad: pending?.interruptedCad ?? 0,
    nextPayoutOn: pending?.nextOn ?? null,
    setUp,
    settingUp,
    error,
    reload,
  };
}
