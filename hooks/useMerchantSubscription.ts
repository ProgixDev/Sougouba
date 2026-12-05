import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState } from 'react';
import type { PurchasesPackage } from 'react-native-purchases';

import { vendorsApi } from '@/data/api';
import type { MerchantSubscription } from '@/data/api/vendors';
import { ApiError } from '@/data/http';
import { useT } from '@/lib/i18n/useT';
import { buy, monthlyPackage, openStoreSubscriptions, restore, storePurchasesAvailable } from '@/lib/purchases';
import { useSessionStore } from '@/store/useSessionStore';

export interface MerchantSubscriptionState {
  /** Null until read, and when the read failed — the screen then states the price and offers nothing. */
  subscription: MerchantSubscription | null;
  /** False until the first read has answered, one way or the other. */
  loaded: boolean;
  /**
   * True when the app may sell the subscription now: a store to buy from, a
   * shop not already paying, and no free period running — Apple and Google
   * charge on the day of purchase, and no merchant pays for a free day.
   */
  canSubscribe: boolean;
  /** The month's price as the store writes it (« 69,99 $ CA »). Null until the store has answered. */
  storePrice: string | null;
  /** Buys the subscription through Apple or Google, then has the server read it. */
  subscribe: () => Promise<void>;
  /** Where it is cancelled or its card changed: the store's settings, or Stripe's portal for a shop that pays on the web. */
  manage: () => Promise<void>;
  /** Gives back a subscription this store account already paid for — a new phone, a reinstall. */
  restorePurchases: () => Promise<void>;
  /** Reads it again — it may have been paid from another screen. */
  reload: () => Promise<void>;
  /** True while the store or a Stripe page is open, or the server is reading the purchase. */
  busy: boolean;
  /** Why the last action failed, worded for the merchant. */
  error: string | null;
}

const LIVE: MerchantSubscription['status'][] = ['active', 'past_due'];

/** A failure worded for the merchant already, shown as it is. */
class StoreError extends Error {}

/** Bought in the app: managed in the phone's settings, never in Stripe's portal. */
export const inStore = (subscription: MerchantSubscription | null): boolean =>
  subscription?.source === 'app_store' || subscription?.source === 'play_store';

/**
 * The shop's monthly subscription: where it stands, and what a merchant can do
 * about it.
 *
 * **Bought through Apple or Google** (their rule for anything digital sold in
 * an app), via RevenueCat (`lib/purchases.ts`). After a purchase or a restore
 * the server reads it from RevenueCat (`syncStoreSubscription`), and its answer
 * is what the screen shows — the store's word alone never puts a shop online.
 *
 * A shop that subscribed on the web portal pays Stripe; it is managed in
 * Stripe's portal, opened in an auth session that closes itself on
 * `sougouba://subscription-return`. The app never starts a Stripe subscription.
 *
 * `active` is false until the shop is approved: there is nothing to bill a
 * shop that cannot sell yet. It stays true for a shop offline for its
 * subscription — that shop is exactly who needs this.
 *
 * Reading the subscription is also what brings such a shop back: the server
 * puts the shop where it belongs on every read.
 */
export function useMerchantSubscription(active: boolean): MerchantSubscriptionState {
  const t = useT();
  const userId = useSessionStore((s) => s.user?.id ?? null);
  const [subscription, setSubscription] = useState<MerchantSubscription | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pkg, setPkg] = useState<PurchasesPackage | null>(null);

  const reload = useCallback(async () => {
    if (!active) return;
    try {
      setSubscription(await vendorsApi.getMySubscription());
    } catch {
      // Not worth an error on the profile: the plan card still states the price.
      setSubscription(null);
    } finally {
      setLoaded(true);
    }
  }, [active]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const canSubscribe =
    storePurchasesAvailable() &&
    userId !== null &&
    subscription !== null &&
    !LIVE.includes(subscription.status) &&
    !subscription.freeUntil;

  // The store's own price, shown on the button: Apple requires the price the merchant will pay.
  useEffect(() => {
    if (!canSubscribe || !userId || pkg) return;
    let alive = true;
    monthlyPackage(userId)
      .then((found) => {
        if (alive) setPkg(found);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [canSubscribe, userId, pkg]);

  /** Runs one action: one at a time, its failure worded for the merchant. */
  const run = useCallback(
    async (action: () => Promise<void>) => {
      if (busy) return;
      setError(null);
      setBusy(true);
      try {
        await action();
      } catch (cause) {
        if (__DEV__ && !(cause instanceof ApiError)) console.warn('[subscription]', cause);
        setError(cause instanceof ApiError || cause instanceof StoreError ? cause.message : t('common.genericError'));
      } finally {
        setBusy(false);
      }
    },
    [busy, t]
  );

  const subscribe = useCallback(
    () =>
      run(async () => {
        if (!userId || !canSubscribe) return;
        const offer = pkg ?? (await monthlyPackage(userId));
        if (!offer) throw new StoreError(t('business.subscription.notInStore'));
        if (!(await buy(userId, offer))) return; // The merchant closed the store's sheet.
        setSubscription(await vendorsApi.syncStoreSubscription());
      }),
    [run, userId, canSubscribe, pkg]
  );

  const restorePurchases = useCallback(
    () =>
      run(async () => {
        if (!userId) return;
        await restore(userId);
        const read = await vendorsApi.syncStoreSubscription();
        setSubscription(read);
        if (!LIVE.includes(read.status)) setError(t('business.subscription.nothingToRestore'));
      }),
    [run, userId, t]
  );

  const manage = useCallback(
    () =>
      run(async () => {
        if (inStore(subscription)) {
          if (userId) await openStoreSubscriptions(userId);
        } else {
          const url = await vendorsApi.openSubscriptionPortal();
          await WebBrowser.openAuthSessionAsync(url, vendorsApi.SUBSCRIPTION_RETURN_URL);
        }
        // Whatever happened there — cancelled, card changed, nothing — the server says where it stands now.
        await reload();
      }),
    [run, subscription, userId, reload]
  );

  return {
    subscription,
    loaded,
    canSubscribe,
    storePrice: pkg?.product.priceString ?? null,
    subscribe,
    manage,
    restorePurchases,
    reload,
    busy,
    error,
  };
}
