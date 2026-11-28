import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { vendorsApi } from '@/data/api';
import type { Vendor } from '@/data/types';
import { useSessionStore } from '@/store/useSessionStore';

/**
 * What stands between a merchant account and its shop's screens. `missing` has
 * never filed anything, `pending` is waiting on a human, `changes` was sent
 * back with something to fix, `rejected` was turned down for good.
 */
export type ShopGateState = 'missing' | 'pending' | 'changes' | 'rejected';

export interface OwnerVendorState {
  vendor: Vendor | null;
  loading: boolean;
  /** No shop at all — this account picked the role but never filed anything. */
  missing: boolean;
  /** A shop exists but nobody has cleared it yet. */
  pending: boolean;
  /** Live on the platform: customers see the shop and can order from it. */
  approved: boolean;
  /** Approved, but offline until the monthly subscription is in order. */
  onHold: boolean;
  /**
   * The platform approved this shop, whether it is selling or offline for its
   * subscription. What a screen about the shop's money asks: the subscription
   * can be paid, and what was sold is still owed, either way.
   */
  accepted: boolean;
  /**
   * The screen to show instead of the shop's tabs, or null when the tabs are
   * theirs to use. A suspended shop is not gated: it traded, and its orders
   * and what it is owed are on those tabs.
   */
  gate: ShopGateState | null;
  reload: () => Promise<void>;
}

function gateFor(vendor: Vendor | null): ShopGateState | null {
  if (!vendor) return 'missing';
  if (vendor.status === 'pending') return 'pending';
  if (vendor.status === 'changes_requested') return 'changes';
  if (vendor.status === 'rejected') return 'rejected';
  return null;
}

/**
 * Resolves the shop belonging to the signed-in merchant.
 *
 * Three states, not two. It used to answer "linked or not", which was enough
 * while registration happened somewhere else — a shop either arrived attached
 * to the account or never existed. Now that a merchant fills the form in the
 * app, "no shop" and "a shop waiting on an administrator" are different things,
 * and the difference is exactly what the screen has to say: one asks for a form,
 * the other asks for patience.
 *
 * Sibling of `useCourierProfile`, which needs the same three positions for the
 * same reason.
 *
 * Looked up by owner rather than by a session field: `status` lives on the shop
 * and can change without the session knowing, and a shop filed in this session
 * exists before any approval writes `vendorId` back to the account.
 */
export function useOwnerVendor(): OwnerVendorState {
  const userId = useSessionStore((s) => s.user?.id);
  const vendorId = useSessionStore((s) => s.user?.vendorId);
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!userId) {
      setVendor(null);
      return;
    }
    const found = vendorId
      ? await vendorsApi.getVendorById(vendorId)
      : await vendorsApi.getVendorByOwnerId(userId);
    setVendor(found ?? null);
  }, [userId, vendorId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    reload().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [reload]);

  // Each business tab holds its own copy of the shop. Without this, approving
  // or adopting a shop from one tab left the tabs already visited on the
  // "pending" screen. Quiet re-read — no `loading`, so an open screen does not
  // blank out. The first focus is the mount, which the effect above covers.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) void reload();
      focusedOnce.current = true;
    }, [reload])
  );

  return {
    vendor,
    loading,
    missing: !loading && !vendor,
    pending: !loading && vendor?.status === 'pending',
    approved: !loading && vendor?.status === 'approved',
    onHold: !loading && vendor?.status === 'subscription_hold',
    accepted: !loading && (vendor?.status === 'approved' || vendor?.status === 'subscription_hold'),
    gate: loading ? null : gateFor(vendor),
    reload,
  };
}
