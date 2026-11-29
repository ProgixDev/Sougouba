import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import type { SettingsService } from '../loyalty/settings.service.js';
import type { PaymentsService } from '../orders/payments.service.js';
import { ConnectService } from './connect.service.js';
import type { SubscriptionEnforcementService } from './subscription-enforcement.service.js';

/** Collaborators the older tests never reach: the setting is off and no shop is moved. */
const settingsOff = { all: async () => ({ payoutAccountRequired: false }) } as unknown as SettingsService;
const noEnforcement = { apply: vi.fn(async () => undefined) } as unknown as SubscriptionEnforcementService;

/** A shop's row in `merchant_subscriptions`, and what Stripe says about its account. */
function harness(setup: { accountId?: string | null; stripe?: { payoutsEnabled: boolean; detailsSubmitted: boolean } | Error; configured?: boolean }) {
  const row = setup.accountId === undefined ? null : { stripe_connect_account_id: setup.accountId };
  const db = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) }) }) }),
  } as unknown as Db;
  const getConnectAccount = vi.fn(async () => {
    if (setup.stripe instanceof Error) throw setup.stripe;
    return { chargesEnabled: false, ...(setup.stripe ?? { payoutsEnabled: false, detailsSubmitted: false }) };
  });
  const payments = { isConfigured: setup.configured ?? true, getConnectAccount } as unknown as PaymentsService;
  return { service: new ConnectService(db, payments, settingsOff, noEnforcement), getConnectAccount };
}

describe('a shop’s Stripe account, as the back office reads it', () => {
  it('has not been started while the shop has no account — without asking Stripe', async () => {
    const { service, getConnectAccount } = harness({});
    await expect(service.vendorPayoutState('shop-1')).resolves.toEqual({ state: 'not_started' });

    const blank = harness({ accountId: null });
    await expect(blank.service.vendorPayoutState('shop-1')).resolves.toEqual({ state: 'not_started' });
    expect(getConnectAccount).not.toHaveBeenCalled();
  });

  it('is unfinished, under review, or active — as Stripe says', async () => {
    const state = (stripe: { payoutsEnabled: boolean; detailsSubmitted: boolean }) =>
      harness({ accountId: 'acct_1', stripe }).service.vendorPayoutState('shop-1');

    await expect(state({ detailsSubmitted: false, payoutsEnabled: false })).resolves.toEqual({ state: 'onboarding' });
    await expect(state({ detailsSubmitted: true, payoutsEnabled: false })).resolves.toEqual({ state: 'review' });
    await expect(state({ detailsSubmitted: true, payoutsEnabled: true })).resolves.toEqual({ state: 'active' });
  });

  it('says it does not know, rather than "not linked", when Stripe cannot be asked', async () => {
    await expect(harness({ accountId: 'acct_1', stripe: new Error('timeout') }).service.vendorPayoutState('shop-1')).resolves.toEqual({
      state: 'unavailable',
    });
    await expect(harness({ accountId: 'acct_1', configured: false }).service.vendorPayoutState('shop-1')).resolves.toEqual({
      state: 'unavailable',
    });
  });
});

/**
 * A database with one shop and one courier, their Stripe rows, and updates
 * that land: enough to see what is written down when Stripe is asked.
 */
function world(setup: {
  shop?: { stripe_connect_account_id: string | null; payouts_ready?: boolean } | null;
  courier?: { stripe_connect_account_id: string | null; status: string } | null;
  stripe: { payoutsEnabled: boolean; detailsSubmitted: boolean } | Error;
  required?: boolean;
  /** More shops, for the read of every account at once. */
  others?: Record<string, { stripe_connect_account_id: string | null; payouts_ready?: boolean }>;
}) {
  const shops = new Map<string, { stripe_connect_account_id: string | null; payouts_ready?: boolean }>();
  if (setup.shop) shops.set('shop-1', { ...setup.shop });
  for (const [id, row] of Object.entries(setup.others ?? {})) shops.set(id, { ...row });
  const courier = setup.courier ? { ...setup.courier } : null;

  function query(table: string) {
    let patch: Record<string, unknown> | null = null;
    let onlyLinked = false;
    let target: string | null = null;
    const q = {
      select: () => q,
      update: (values: Record<string, unknown>) => ((patch = values), q),
      not: () => ((onlyLinked = true), q),
      eq: (_column: string, value: string) => {
        target = value;
        if (!patch) return q;
        if (table === 'merchant_subscriptions') Object.assign(shops.get(value) ?? {}, patch);
        if (table === 'courier_payouts' && courier) Object.assign(courier, patch);
        return Promise.resolve({ data: null, error: null });
      },
      maybeSingle: () => {
        if (table === 'vendors') return Promise.resolve({ data: { id: 'shop-1' }, error: null });
        if (table === 'couriers') return Promise.resolve({ data: { id: 'courier-1' }, error: null });
        if (table === 'courier_payouts') return Promise.resolve({ data: courier, error: null });
        return Promise.resolve({ data: shops.get(target ?? 'shop-1') ?? null, error: null });
      },
    };
    // The read of every linked shop is awaited as a list.
    const list = () =>
      Promise.resolve({
        data: [...shops].filter(([, row]) => !onlyLinked || row.stripe_connect_account_id).map(([vendor_id, row]) => ({ vendor_id, ...row })),
        error: null,
      });
    return Object.assign(q, { list });
  }

  const from = (table: string) => {
    const q = query(table);
    // `select('*').not(...)` with nothing after it is the list read.
    const originalNot = q.not;
    q.not = (() => {
      originalNot();
      return q.list();
    }) as never;
    return q;
  };

  const getConnectAccount = vi.fn(async () => {
    if (setup.stripe instanceof Error) throw setup.stripe;
    return { chargesEnabled: false, ...setup.stripe };
  });
  const apply = vi.fn(async () => undefined);
  const service = new ConnectService(
    { from } as unknown as Db,
    { isConfigured: true, getConnectAccount } as unknown as PaymentsService,
    { all: async () => ({ payoutAccountRequired: setup.required ?? false }) } as unknown as SettingsService,
    { apply } as unknown as SubscriptionEnforcementService
  );
  return { service, shops, courier, apply, getConnectAccount };
}

describe('what Stripe says about a shop’s account, written down', () => {
  const active = { payoutsEnabled: true, detailsSubmitted: true };
  const verifying = { payoutsEnabled: false, detailsSubmitted: true };

  it('records the account as active the first time Stripe says so, and puts the shop where it belongs', async () => {
    const w = world({ shop: { stripe_connect_account_id: 'acct_1', payouts_ready: false }, stripe: active, required: true });
    const status = await w.service.vendorStatus('user-1');

    expect(status).toMatchObject({ payoutsEnabled: true, required: true });
    expect(w.shops.get('shop-1')?.payouts_ready).toBe(true);
    // The read that follows Stripe's form is the one that brings the shop online.
    expect(w.apply).toHaveBeenCalledWith('shop-1');
  });

  it('writes nothing, and moves nothing, when Stripe says what was already written', async () => {
    const w = world({ shop: { stripe_connect_account_id: 'acct_1', payouts_ready: true }, stripe: active });
    await w.service.vendorStatus('user-1');
    expect(w.apply).not.toHaveBeenCalled();

    const waiting = world({ shop: { stripe_connect_account_id: 'acct_1', payouts_ready: false }, stripe: verifying });
    await waiting.service.vendorStatus('user-1');
    expect(waiting.shops.get('shop-1')?.payouts_ready).toBe(false);
    expect(waiting.apply).not.toHaveBeenCalled();
  });

  it('records an account Stripe has stopped paying into, and settles the shop', async () => {
    const w = world({ shop: { stripe_connect_account_id: 'acct_1', payouts_ready: true }, stripe: verifying, required: true });
    await w.service.vendorStatus('user-1');
    expect(w.shops.get('shop-1')?.payouts_ready).toBe(false);
    expect(w.apply).toHaveBeenCalledWith('shop-1');
  });

  it('tells a shop with no account whether one is required, without asking Stripe', async () => {
    const w = world({ shop: null, stripe: active, required: true });
    await expect(w.service.vendorStatus('user-1')).resolves.toEqual({
      onboarded: false,
      chargesEnabled: false,
      payoutsEnabled: false,
      status: 'not_started',
      required: true,
    });
    expect(w.getConnectAccount).not.toHaveBeenCalled();
  });

  it('writes the answer down when the back office opens the shop’s file — and does not move the shop', async () => {
    const w = world({ shop: { stripe_connect_account_id: 'acct_1', payouts_ready: false }, stripe: active, required: true });
    await expect(w.service.vendorPayoutState('shop-1')).resolves.toEqual({ state: 'active' });
    expect(w.shops.get('shop-1')?.payouts_ready).toBe(true);
    expect(w.apply).not.toHaveBeenCalled();
  });

  it('asks Stripe about every shop with an account, and only those', async () => {
    const w = world({
      shop: { stripe_connect_account_id: 'acct_1', payouts_ready: false },
      others: {
        'shop-2': { stripe_connect_account_id: 'acct_2', payouts_ready: true },
        'shop-3': { stripe_connect_account_id: null },
      },
      stripe: active,
    });
    await expect(w.service.refreshVendorReadiness()).resolves.toEqual({ asked: 2, changed: 1 });
    expect(w.getConnectAccount).toHaveBeenCalledTimes(2);
    expect(w.shops.get('shop-1')?.payouts_ready).toBe(true);
    // Shops are not moved here: the pass that follows does that.
    expect(w.apply).not.toHaveBeenCalled();
  });

  it('keeps what was written for a shop Stripe cannot answer for', async () => {
    const w = world({ shop: { stripe_connect_account_id: 'acct_1', payouts_ready: true }, stripe: new Error('timeout') });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(w.service.refreshVendorReadiness()).resolves.toEqual({ asked: 1, changed: 0 });
    expect(w.shops.get('shop-1')?.payouts_ready).toBe(true);
  });
});

describe('what Stripe says about a courier’s account, written down', () => {
  it('records it as active, which is what lets the courier go on shift', async () => {
    const w = world({ courier: { stripe_connect_account_id: 'acct_c', status: 'onboarding' }, stripe: { payoutsEnabled: true, detailsSubmitted: true }, required: true });
    await expect(w.service.courierStatus('user-1')).resolves.toMatchObject({ payoutsEnabled: true, status: 'active', required: true });
    expect(w.courier?.status).toBe('active');
  });

  it('tells a form that is finished from one that is not', async () => {
    const review = world({ courier: { stripe_connect_account_id: 'acct_c', status: 'onboarding' }, stripe: { payoutsEnabled: false, detailsSubmitted: true } });
    await review.service.courierStatus('user-1');
    expect(review.courier?.status).toBe('review');

    const unfinished = world({ courier: { stripe_connect_account_id: 'acct_c', status: 'active' }, stripe: { payoutsEnabled: false, detailsSubmitted: false } });
    await unfinished.service.courierStatus('user-1');
    expect(unfinished.courier?.status).toBe('onboarding');
  });
});
