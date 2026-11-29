import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { productsApi, vendorsApi } from '@/data/api';
import type { MerchantSubscription } from '@/data/api/vendors';
import type { Vendor } from '@/data/types';

export type ShopSetupStepKey = 'products' | 'cover' | 'payouts' | 'subscription';

export interface ShopSetupStep {
  key: ShopSetupStepKey;
  done: boolean;
}

export interface ShopSetup {
  /**
   * What a shop needs before it can really trade, in the order to do it.
   * Null while the answers are being read, and again once every step is done —
   * either way there is nothing to show.
   */
  steps: ShopSetupStep[] | null;
  reload: () => Promise<void>;
}

/**
 * What is still missing from a shop an administrator has just approved.
 *
 * Approval puts the shop in front of customers as it stands: no product, no
 * photo, nowhere for its money to go. Nothing said so — the dashboard opened
 * on "Rien en attente", which reads as a quiet day rather than an empty shop.
 *
 * Three questions, each asked where its answer lives: the shelf's row count,
 * the cover on the shop itself, and Stripe's word on the payout account.
 * A step that is done is never asked about again in this session, so a shop
 * that is set up costs two small reads at launch and none after.
 *
 * `active` is false until the shop is approved: the first two can be done
 * while waiting, but the API refuses to open a payout account for a file an
 * administrator may still reject.
 *
 * A fourth step while the monthly subscription is required to sell: a shop
 * starts on a free period, and this is where it is told until when and can
 * subscribe before it ends. `subscription` is the caller's reading of it
 * (`useMerchantSubscription`) — the row opens Stripe through that same hook,
 * so the two must be one. Left out while it is unread, or not required.
 */
export function useShopSetup(
  vendor: Vendor | null,
  active: boolean,
  subscription: MerchantSubscription | null = null
): ShopSetup {
  const vendorId = active ? vendor?.id : undefined;
  const [hasProducts, setHasProducts] = useState<boolean | null>(null);
  // `unknown`: Stripe could not be asked. The step is left out rather than
  // guessed — sending a merchant to a form that cannot open is worse.
  const [payouts, setPayouts] = useState<boolean | 'unknown' | null>(null);
  const settled = useRef({ products: false, payouts: false });
  const current = useRef(vendorId);

  useEffect(() => {
    current.current = vendorId;
    settled.current = { products: false, payouts: false };
    setHasProducts(null);
    setPayouts(null);
  }, [vendorId]);

  const reload = useCallback(async () => {
    if (!vendorId) return;
    const stillThisShop = () => current.current === vendorId;

    await Promise.all([
      settled.current.products
        ? undefined
        : // One row asked for, the total read.
          productsApi.getMyProductsPage({}, 0, 1).then(
            (page) => {
              if (!stillThisShop()) return;
              settled.current.products = page.total > 0;
              setHasProducts(page.total > 0);
            },
            // Unread stays unread: the card waits rather than claim the shelves are empty.
            () => undefined
          ),
      settled.current.payouts
        ? undefined
        : vendorsApi.getPayoutStatus().then(
            (status) => {
              if (!stillThisShop()) return;
              // The form is filled in: what is left is Stripe's check, not the merchant's step.
              const done = status.onboarded || status.payoutsEnabled;
              settled.current.payouts = done;
              setPayouts(done);
            },
            () => {
              if (stillThisShop()) setPayouts((known) => known ?? 'unknown');
            }
          ),
    ]);
  }, [vendorId]);

  // On every return to the screen: each step is done somewhere else in the stack.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload])
  );

  const cover = vendor?.coverUrl;
  // Paying, or owing a payment: either way the shop has subscribed, and what is left is not this card's to say.
  const subscribed = subscription?.status === 'active' || subscription?.status === 'past_due';
  const mustSubscribe = Boolean(subscription?.required && subscription.available);
  const steps = useMemo(() => {
    if (!vendorId || hasProducts === null || payouts === null) return null;
    const list: ShopSetupStep[] = [
      { key: 'products', done: hasProducts },
      { key: 'cover', done: Boolean(cover) },
      ...(payouts === 'unknown' ? [] : [{ key: 'payouts' as const, done: payouts }]),
      ...(mustSubscribe ? [{ key: 'subscription' as const, done: subscribed }] : []),
    ];
    return list.every((step) => step.done) ? null : list;
  }, [vendorId, hasProducts, payouts, cover, mustSubscribe, subscribed]);

  return { steps, reload };
}
