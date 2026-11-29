import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';

import { useMerchantSubscription } from '@/hooks/useMerchantSubscription';

/**
 * Why an approved shop is offline — which decides what its tabs show.
 *
 * - `none` — it is not: the tabs are its own.
 * - `loading` — it is, and why has not been read yet.
 * - `subscription` — its monthly subscription is not in order. Nothing can be
 *   sold until it is paid: the dashboard, the catalogue and the figures give
 *   way to the pay screen (`SubscriptionPaywall`).
 * - `payouts` — it has no active payout account, while one is required. This
 *   is a shop that is still setting itself up, usually one approved minutes
 *   ago: it needs its catalogue and its first-steps card, not a wall. Its tabs
 *   stay, under a line that says customers cannot order yet and why.
 */
export type ShopHold = 'none' | 'loading' | 'subscription' | 'payouts';

/**
 * The shop's status only says "offline until the merchant settles something";
 * what that something is comes with the subscription's standing, which the
 * server works out from both rules. Read when the shop is on hold, and again
 * on every return to the screen — a payout account set up on another screen
 * changes the answer, and reading it is also what brings the shop back online.
 *
 * A server older than the payout rule sends no cause: offline then always
 * meant the subscription.
 */
export function useShopHold(onHold: boolean): ShopHold {
  const { subscription, loaded, reload } = useMerchantSubscription(onHold);

  // The first focus is the mount, which the hook's own read covers.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current && onHold) void reload();
      focusedOnce.current = true;
    }, [onHold, reload])
  );

  if (!onHold) return 'none';
  if (!loaded) return 'loading';
  return subscription?.offlineCause === 'no_payout_account' ? 'payouts' : 'subscription';
}
