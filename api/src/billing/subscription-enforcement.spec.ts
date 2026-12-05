import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import type { SettingsService } from '../loyalty/settings.service.js';
import type { MailService } from '../mail/mail.service.js';
import type { NotifyService } from '../notifications/notify.service.js';
import { SubscriptionEnforcementService } from './subscription-enforcement.service.js';

type ShopStatus = 'pending' | 'approved' | 'suspended' | 'rejected' | 'subscription_hold';
type Subscription = {
  status: 'inactive' | 'active' | 'past_due' | 'canceled';
  past_due_since?: string | null;
  free_until?: string | null;
  free_reminders?: number;
  payouts_ready?: boolean;
};

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/** 10:00 in Montréal on a winter day: inside the hours a reminder is sent. */
const MORNING = new Date('2026-12-10T15:00:00.000Z');
/** 01:00 in Montréal the same day. */
const NIGHT = new Date('2026-12-10T06:00:00.000Z');
const at = (now: Date) => vi.useFakeTimers({ toFake: ['Date'], now });

afterEach(() => {
  vi.useRealTimers();
});

/**
 * A database holding shops and their subscriptions, the two settings, and a
 * `vendor_subscription_hold` that behaves as the real one does: it moves a
 * shop only from the status that direction expects, and says whether it did.
 */
function harness(setup: {
  shops: Record<string, ShopStatus>;
  subscriptions?: Record<string, Subscription>;
  required?: boolean;
  graceDays?: number;
  trialDays?: number;
  fee?: number;
  stripe?: boolean;
  payoutRequired?: boolean;
}) {
  const shops = new Map(Object.entries(setup.shops));
  const subscriptions = new Map(Object.entries(setup.subscriptions ?? {}));

  /**
   * One PostgREST query: filters pile up, and it answers as a list or as one
   * row. An `update` is applied to whatever the filters left when the query is
   * closed by `select`, and answers with the rows it changed.
   */
  function query(table: string) {
    let rows: Record<string, unknown>[] =
      table === 'vendors'
        ? [...shops].map(([id, status]) => ({ id, status, name: `Shop ${id}`, ownerId: `owner-${id}` }))
        : [...subscriptions].map(([vendor_id, row]) => ({ vendor_id, ...row }));
    let patch: Partial<Subscription> | null = null;
    const q = {
      select: () => {
        if (!patch) return q;
        for (const row of rows) {
          const id = row.vendor_id as string;
          subscriptions.set(id, { ...(subscriptions.get(id) as Subscription), ...patch });
        }
        return Promise.resolve({ data: rows, error: null });
      },
      update: (values: Partial<Subscription>) => ((patch = values), q),
      order: () => q,
      eq: (column: string, value: unknown) => ((rows = rows.filter((r) => r[column] === value)), q),
      lt: (column: string, value: number) => ((rows = rows.filter((r) => Number(r[column] ?? 0) < value)), q),
      in: (column: string, values: unknown[]) => ((rows = rows.filter((r) => values.includes(r[column]))), q),
      range: (from: number, to: number) => Promise.resolve({ data: rows.slice(from, to + 1), error: null }),
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    };
    return q;
  }

  const rpc = vi.fn(async (_name: string, args: { p_vendor_id: string; p_hold: boolean; p_cause: string }) => {
    const expected = args.p_hold ? 'approved' : 'subscription_hold';
    if (shops.get(args.p_vendor_id) !== expected) return { data: false, error: null };
    shops.set(args.p_vendor_id, args.p_hold ? 'subscription_hold' : 'approved');
    return { data: true, error: null };
  });

  const settings = {
    all: async () => ({
      subscriptionRequired: setup.required ?? true,
      subscriptionGraceDays: setup.graceDays ?? 7,
      subscriptionTrialDays: setup.trialDays ?? 30,
      monthlySubscriptionCad: setup.fee ?? 70,
      payoutAccountRequired: setup.payoutRequired ?? false,
    }),
  } as unknown as SettingsService;
  const notify = {
    shopTakenOffline: vi.fn(async () => undefined),
    shopBackOnline: vi.fn(async () => undefined),
    freePeriodEnding: vi.fn(async () => undefined),
    subscriptionNowRequired: vi.fn(async () => undefined),
  };
  const config = { get: () => ((setup.stripe ?? true) ? 'sk_test_x' : undefined) } as unknown as ConfigService<Env, true>;
  const mail = { send: vi.fn(async (_mail: { to: string; subject: string; text: string }) => undefined) };
  const auth = { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@example.test` } } }) } };

  const service = new SubscriptionEnforcementService(
    { from: query, rpc, auth } as unknown as Db,
    settings,
    notify as unknown as NotifyService,
    config,
    mail as unknown as MailService
  );
  return { service, shops, subscriptions, rpc, notify, mail, status: (id: string) => shops.get(id) };
}

describe('one shop, settled', () => {
  it('goes offline when the subscription is required and it has none — and is told why', async () => {
    const h = harness({ shops: { a: 'approved' } });
    const result = await h.service.apply('a');

    expect(result.outcome).toBe('held');
    expect(h.status('a')).toBe('subscription_hold');
    expect(h.rpc).toHaveBeenCalledWith('vendor_subscription_hold', { p_vendor_id: 'a', p_hold: true, p_cause: 'never_subscribed' });
    expect(h.notify.shopTakenOffline).toHaveBeenCalledWith('a', 'never_subscribed', false);
  });

  it('comes back the moment its subscription is in order', async () => {
    const h = harness({ shops: { a: 'subscription_hold' }, subscriptions: { a: { status: 'active' } } });
    const result = await h.service.apply('a');

    expect(result.outcome).toBe('released');
    expect(h.status('a')).toBe('approved');
    expect(h.rpc).toHaveBeenCalledWith('vendor_subscription_hold', { p_vendor_id: 'a', p_hold: false, p_cause: 'in_order' });
    expect(h.notify.shopBackOnline).toHaveBeenCalledWith('a');
  });

  it('is left alone when it is already where it belongs', async () => {
    const paid = harness({ shops: { a: 'approved' }, subscriptions: { a: { status: 'active' } } });
    expect((await paid.service.apply('a')).outcome).toBe('unchanged');
    const unpaid = harness({ shops: { a: 'subscription_hold' } });
    expect((await unpaid.service.apply('a')).outcome).toBe('unchanged');

    expect(paid.rpc).not.toHaveBeenCalled();
    expect(unpaid.rpc).not.toHaveBeenCalled();
    expect(unpaid.notify.shopTakenOffline).not.toHaveBeenCalled();
  });

  it('keeps selling through the grace period after a failed renewal, then goes offline', async () => {
    const within = harness({ shops: { a: 'approved' }, subscriptions: { a: { status: 'past_due', past_due_since: daysAgo(2) } } });
    const result = await within.service.apply('a');
    expect(result.outcome).toBe('unchanged');
    expect(result.standing).toMatchObject({ inOrder: true, cause: 'past_due' });
    expect(result.standing.offlineAt).not.toBeNull();

    const after = harness({ shops: { a: 'approved' }, subscriptions: { a: { status: 'past_due', past_due_since: daysAgo(8) } } });
    expect((await after.service.apply('a')).outcome).toBe('held');
    expect(after.notify.shopTakenOffline).toHaveBeenCalledWith('a', 'past_due', false);
  });

  it('never touches a shop an administrator has pending, rejected or suspended', async () => {
    for (const status of ['pending', 'rejected', 'suspended'] as const) {
      const h = harness({ shops: { a: status } });
      const result = await h.service.apply('a');
      expect(result.outcome).toBe('unchanged');
      // Its owner's screen still shows where the subscription stands.
      expect(result.standing.cause).toBe('never_subscribed');
      expect(h.status('a')).toBe(status);
      expect(h.rpc).not.toHaveBeenCalled();
    }
  });

  it('moves it without a message when the caller has one of its own to send', async () => {
    const h = harness({ shops: { a: 'approved' } });
    expect((await h.service.apply('a', { silent: true })).outcome).toBe('held');
    expect(h.notify.shopTakenOffline).not.toHaveBeenCalled();
  });

  it('reports nothing moved when someone else moved the shop first', async () => {
    const h = harness({ shops: { a: 'approved' } });
    // An administrator suspends it between the read and the write.
    h.rpc.mockImplementationOnce(async () => ({ data: false, error: null }));
    expect((await h.service.apply('a')).outcome).toBe('unchanged');
    expect(h.notify.shopTakenOffline).not.toHaveBeenCalled();
  });
});

describe('the rule', () => {
  it('is not in force while the administrator has not required the subscription', async () => {
    const h = harness({ shops: { a: 'approved' }, required: false });
    expect((await h.service.apply('a')).outcome).toBe('unchanged');
    expect(await h.service.rule()).toEqual({ required: false, graceDays: 7, payoutRequired: false });
  });

  it('is not in force when there is nothing a shop could subscribe to', async () => {
    // No fee: nothing to pay. No Stripe on this server: nowhere to pay it. Requiring
    // it then would take every shop offline with no way back.
    expect((await harness({ shops: {}, fee: 0 }).service.rule()).required).toBe(false);
    expect((await harness({ shops: {}, stripe: false }).service.rule()).required).toBe(false);
  });
});

describe('the pass over every shop', () => {
  const mixed = () =>
    harness({
      shops: {
        paid: 'approved',
        never: 'approved',
        late: 'approved',
        'too-late': 'approved',
        ended: 'approved',
        'paid-again': 'subscription_hold',
        'still-unpaid': 'subscription_hold',
        waiting: 'pending',
        banned: 'suspended',
      },
      subscriptions: {
        paid: { status: 'active' },
        late: { status: 'past_due', past_due_since: daysAgo(1) },
        'too-late': { status: 'past_due', past_due_since: daysAgo(30) },
        ended: { status: 'canceled' },
        'paid-again': { status: 'active' },
        'still-unpaid': { status: 'inactive' },
      },
    });

  it('takes offline every shop whose subscription is not in order, and brings back those that paid', async () => {
    const h = mixed();
    await expect(h.service.sweep()).resolves.toEqual({ held: 3, released: 1 });

    expect(Object.fromEntries(h.shops)).toEqual({
      paid: 'approved',
      never: 'subscription_hold',
      late: 'approved',
      'too-late': 'subscription_hold',
      ended: 'subscription_hold',
      'paid-again': 'approved',
      'still-unpaid': 'subscription_hold',
      waiting: 'pending',
      banned: 'suspended',
    });
    expect(h.notify.shopTakenOffline).toHaveBeenCalledTimes(3);
    expect(h.notify.shopBackOnline).toHaveBeenCalledTimes(1);
  });

  it('changes nothing the second time', async () => {
    const h = mixed();
    await h.service.sweep();
    h.rpc.mockClear();
    await expect(h.service.sweep()).resolves.toEqual({ held: 0, released: 0 });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('brings every held shop back when the rule is lifted', async () => {
    const h = harness({ shops: { a: 'subscription_hold', b: 'subscription_hold', c: 'approved' }, required: false });
    await expect(h.service.sweep()).resolves.toEqual({ held: 0, released: 2 });
    expect(h.rpc).toHaveBeenCalledWith('vendor_subscription_hold', { p_vendor_id: 'a', p_hold: false, p_cause: 'not_required' });
    expect([h.status('a'), h.status('b'), h.status('c')]).toEqual(['approved', 'approved', 'approved']);
  });

  it('carries on past a shop that could not be moved', async () => {
    const h = harness({ shops: { a: 'approved', b: 'approved' } });
    h.rpc.mockImplementationOnce(async () => ({ data: null, error: { code: 'XX000', message: 'boom' } }) as never);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(h.service.sweep()).resolves.toEqual({ held: 1, released: 0 });
    expect(h.status('b')).toBe('subscription_hold');
  });
});

describe('what requiring the subscription would do', () => {
  it('counts the live shops with no subscription in order — while the rule is still off', async () => {
    const h = harness({
      required: false,
      shops: { paid: 'approved', never: 'approved', ended: 'approved', late: 'approved', waiting: 'pending' },
      subscriptions: {
        paid: { status: 'active' },
        ended: { status: 'canceled' },
        late: { status: 'past_due', past_due_since: daysAgo(1) },
      },
    });
    await expect(h.service.impact()).resolves.toEqual({
      shops: 4,
      notInOrder: 2,
      enforceable: true,
      graceDays: 7,
      trialDays: 30,
      // None of the four has an active payout account.
      withoutPayoutAccount: 4,
      payoutEnforceable: true,
    });
    // Asking moved nobody.
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('counts a shop on its free period too: it has paid for nothing', async () => {
    const h = harness({
      shops: { paid: 'approved', free: 'approved' },
      subscriptions: { paid: { status: 'active' }, free: { status: 'inactive', free_until: inDays(20) } },
      trialDays: 14,
    });
    await expect(h.service.impact()).resolves.toMatchObject({ shops: 2, notInOrder: 1, trialDays: 14 });
  });

  it('says when requiring it would do nothing at all', async () => {
    const h = harness({ required: false, shops: { a: 'approved' }, fee: 0 });
    expect((await h.service.impact()).enforceable).toBe(false);
  });
});

describe('a shop on its free period', () => {
  it('sells without a subscription until the period ends', async () => {
    const h = harness({ shops: { a: 'approved' }, subscriptions: { a: { status: 'inactive', free_until: inDays(12) } } });
    const result = await h.service.apply('a');

    expect(result.outcome).toBe('unchanged');
    expect(result.standing).toMatchObject({ inOrder: true, free: true, cause: 'never_subscribed' });
    expect(h.status('a')).toBe('approved');
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('keeps selling for the grace days once the period is over, to subscribe in', async () => {
    const h = harness({ shops: { a: 'approved' }, subscriptions: { a: { status: 'inactive', free_until: daysAgo(1) } } });
    await expect(h.service.sweep()).resolves.toEqual({ held: 0, released: 0 });
    expect(h.status('a')).toBe('approved');
  });

  it('goes offline once those days are over too, with nothing subscribed — and is told it was the free period', async () => {
    const h = harness({ shops: { a: 'approved' }, subscriptions: { a: { status: 'inactive', free_until: daysAgo(8) } } });
    await expect(h.service.sweep()).resolves.toEqual({ held: 1, released: 0 });

    expect(h.status('a')).toBe('subscription_hold');
    expect(h.notify.shopTakenOffline).toHaveBeenCalledWith('a', 'never_subscribed', true);
  });

  it('comes back when it is given a new one — the rule switched off and on again', async () => {
    const h = harness({ shops: { a: 'subscription_hold' }, subscriptions: { a: { status: 'inactive', free_until: inDays(30) } } });
    await expect(h.service.sweep()).resolves.toEqual({ held: 0, released: 1 });
    expect(h.status('a')).toBe('approved');
  });
});

describe('the reminders before a free period ends', () => {
  const ending = (days: number, sent = 0) =>
    harness({
      shops: { a: 'approved' },
      subscriptions: { a: { status: 'inactive', free_until: inDays(days), free_reminders: sent } },
    });

  it('says nothing while more than a week is left', async () => {
    at(MORNING);
    const h = ending(20);
    await h.service.sweep();
    expect(h.notify.freePeriodEnding).not.toHaveBeenCalled();
    expect(h.mail.send).not.toHaveBeenCalled();
  });

  it('reminds once a week ahead, by push and by email — and not again on the next pass', async () => {
    at(MORNING);
    const h = ending(6);
    await h.service.sweep();
    await h.service.sweep();

    expect(h.notify.freePeriodEnding).toHaveBeenCalledTimes(1);
    const freeUntil = h.subscriptions.get('a')?.free_until as string;
    // And the last day to subscribe: the grace days after it.
    expect(h.notify.freePeriodEnding).toHaveBeenCalledWith(
      'a',
      freeUntil,
      new Date(new Date(freeUntil).getTime() + 7 * 86_400_000).toISOString()
    );
    expect(h.subscriptions.get('a')?.free_reminders).toBe(1);

    expect(h.mail.send).toHaveBeenCalledTimes(1);
    const mail = h.mail.send.mock.calls[0][0];
    expect(mail.to).toBe('owner-a@example.test');
    // Both languages; subscribe once the period is over, and by when.
    expect(mail.text).toContain('La période gratuite de Shop a');
    expect(mail.text).toContain("Shop a's free period");
    expect(mail.text).toContain('Vous n’êtes facturé qu’à partir de ce jour-là');
    expect(mail.text).toContain('au plus tard le');
  });

  it('reminds a second time two days ahead', async () => {
    at(MORNING);
    const h = ending(1.5, 1);
    await h.service.sweep();
    expect(h.notify.freePeriodEnding).toHaveBeenCalledTimes(1);
    expect(h.subscriptions.get('a')?.free_reminders).toBe(2);

    await h.service.sweep();
    expect(h.notify.freePeriodEnding).toHaveBeenCalledTimes(1);
  });

  it('sends one reminder, not two, to a shop that reaches the last two days having had none', async () => {
    at(MORNING);
    const h = ending(1);
    await h.service.sweep();
    expect(h.notify.freePeriodEnding).toHaveBeenCalledTimes(1);
    expect(h.subscriptions.get('a')?.free_reminders).toBe(2);
  });

  it('waits for the morning rather than waking the merchant', async () => {
    at(NIGHT);
    const h = ending(6);
    await h.service.sweep();
    expect(h.notify.freePeriodEnding).not.toHaveBeenCalled();
    expect(h.subscriptions.get('a')?.free_reminders).toBe(0);

    vi.setSystemTime(MORNING);
    await h.service.sweep();
    expect(h.notify.freePeriodEnding).toHaveBeenCalledTimes(1);
  });

  it('leaves alone a shop that has subscribed, and one whose subscription is not required', async () => {
    at(MORNING);
    const subscribed = harness({
      shops: { a: 'approved' },
      subscriptions: { a: { status: 'active', free_until: inDays(3) } },
    });
    await subscribed.service.sweep();
    expect(subscribed.notify.freePeriodEnding).not.toHaveBeenCalled();

    const optional = harness({
      required: false,
      shops: { a: 'approved' },
      subscriptions: { a: { status: 'inactive', free_until: inDays(3) } },
    });
    await optional.service.sweep();
    expect(optional.notify.freePeriodEnding).not.toHaveBeenCalled();
  });
});

describe('the day the subscription becomes required', () => {
  it('tells every shop on a free period until when — and nobody else', async () => {
    const h = harness({
      shops: { free: 'approved', paid: 'approved', none: 'approved', waiting: 'pending' },
      subscriptions: {
        free: { status: 'inactive', free_until: inDays(30) },
        paid: { status: 'active', free_until: inDays(30) },
        // No free period: this shop is told it is offline, by the pass, not that it has time.
        none: { status: 'inactive' },
      },
    });
    await expect(h.service.announce()).resolves.toBe(1);
    expect(h.notify.subscriptionNowRequired).toHaveBeenCalledTimes(1);
    const freeUntil = h.subscriptions.get('free')?.free_until as string;
    expect(h.notify.subscriptionNowRequired).toHaveBeenCalledWith(
      'free',
      freeUntil,
      new Date(new Date(freeUntil).getTime() + 7 * 86_400_000).toISOString()
    );
  });

  it('says nothing while the subscription is not required', async () => {
    const h = harness({
      required: false,
      shops: { free: 'approved' },
      subscriptions: { free: { status: 'inactive', free_until: inDays(30) } },
    });
    await expect(h.service.announce()).resolves.toBe(0);
    expect(h.notify.subscriptionNowRequired).not.toHaveBeenCalled();
  });
});

describe('a payout account, required', () => {
  const shops = () =>
    harness({
      required: false,
      payoutRequired: true,
      shops: { ready: 'approved', none: 'approved', unfinished: 'approved', 'just-ready': 'subscription_hold', waiting: 'pending' },
      subscriptions: {
        ready: { status: 'inactive', payouts_ready: true },
        // Opened Stripe's form and left it: a row, and nothing Stripe will pay into.
        unfinished: { status: 'inactive', payouts_ready: false },
        'just-ready': { status: 'inactive', payouts_ready: true },
      },
    });

  it('takes offline every shop Stripe will not pay, brings back those it now will, and says why', async () => {
    const h = shops();
    await expect(h.service.sweep()).resolves.toEqual({ held: 2, released: 1 });

    expect(Object.fromEntries(h.shops)).toEqual({
      ready: 'approved',
      none: 'subscription_hold',
      unfinished: 'subscription_hold',
      'just-ready': 'approved',
      waiting: 'pending',
    });
    expect(h.rpc).toHaveBeenCalledWith('vendor_subscription_hold', { p_vendor_id: 'none', p_hold: true, p_cause: 'no_payout_account' });
    expect(h.notify.shopTakenOffline).toHaveBeenCalledWith('none', 'no_payout_account', false);
    // Back for a payout account, not a payment — and logged as in order, the rule being in force.
    expect(h.rpc).toHaveBeenCalledWith('vendor_subscription_hold', { p_vendor_id: 'just-ready', p_hold: false, p_cause: 'in_order' });
  });

  it('holds a shop that is subscribed and paid, all the same', async () => {
    const h = harness({
      payoutRequired: true,
      shops: { a: 'approved' },
      subscriptions: { a: { status: 'active', payouts_ready: false } },
    });
    const result = await h.service.apply('a');
    expect(result.outcome).toBe('held');
    expect(result.standing.cause).toBe('no_payout_account');
  });

  it('is not softened by a free period, and sends no "free period ending" reminder to a shop it holds', async () => {
    at(MORNING);
    const h = harness({
      payoutRequired: true,
      shops: { a: 'approved' },
      subscriptions: { a: { status: 'inactive', free_until: inDays(3), payouts_ready: false } },
    });
    await expect(h.service.sweep()).resolves.toEqual({ held: 1, released: 0 });
    expect(h.notify.freePeriodEnding).not.toHaveBeenCalled();
  });

  it('brings every shop back when the rule is lifted', async () => {
    const h = harness({ required: false, payoutRequired: false, shops: { a: 'subscription_hold' } });
    await expect(h.service.sweep()).resolves.toEqual({ held: 0, released: 1 });
    expect(h.rpc).toHaveBeenCalledWith('vendor_subscription_hold', { p_vendor_id: 'a', p_hold: false, p_cause: 'not_required' });
  });

  it('is not in force on a server that cannot reach Stripe: no shop could ever comply', async () => {
    const h = harness({ required: false, payoutRequired: true, stripe: false, shops: { a: 'approved' } });
    expect((await h.service.rule()).payoutRequired).toBe(false);
    expect((await h.service.apply('a')).outcome).toBe('unchanged');
    expect((await h.service.impact()).payoutEnforceable).toBe(false);
  });

  it('counts, for the administrator, the live shops without an active payout account', async () => {
    const h = shops();
    await expect(h.service.impact()).resolves.toMatchObject({ shops: 4, withoutPayoutAccount: 2 });
    expect(h.rpc).not.toHaveBeenCalled();
  });
});
