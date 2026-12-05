import { describe, expect, it } from 'vitest';

import { firstChargeAt, freeRemindersDue, subscriptionStanding, type SubscriptionFacts } from './subscription-standing.js';

const NOW = new Date('2026-12-10T15:00:00.000Z');
const HOUR = 3_600_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const inDays = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString();
const inHours = (hours: number) => new Date(NOW.getTime() + hours * HOUR).toISOString();

const required = { required: true, graceDays: 7 };
const facts = (
  status: SubscriptionFacts['status'],
  pastDueSince: string | null = null,
  freeUntil: string | null = null
): SubscriptionFacts => ({ status, pastDueSince, freeUntil });

describe('a shop’s subscription, while it is not required', () => {
  it('lets every shop sell, whatever its subscription', () => {
    const optional = { required: false, graceDays: 7 };
    const all = [null, facts('inactive'), facts('active'), facts('past_due', daysAgo(90)), facts('canceled')];
    for (const shop of all) {
      expect(subscriptionStanding(optional, shop, NOW)).toEqual({ inOrder: true, cause: null, offlineAt: null, free: false });
    }
  });
});

describe('a shop’s subscription, once it is required', () => {
  it('is in order when subscribed and paid', () => {
    expect(subscriptionStanding(required, facts('active'), NOW)).toEqual({ inOrder: true, cause: null, offlineAt: null, free: false });
  });

  it('is not in order for a shop that never subscribed — with or without a row', () => {
    const never = { inOrder: false, cause: 'never_subscribed', offlineAt: null, free: false };
    expect(subscriptionStanding(required, null, NOW)).toEqual(never);
    // A row with no subscription: the shop linked its bank account, or opened a checkout it never finished.
    expect(subscriptionStanding(required, facts('inactive'), NOW)).toEqual(never);
  });

  it('is not in order once the subscription has ended', () => {
    expect(subscriptionStanding(required, facts('canceled'), NOW)).toEqual({
      inOrder: false,
      cause: 'canceled',
      offlineAt: null,
      free: false,
    });
  });
});

describe('a failed renewal', () => {
  it('leaves the shop selling for the grace period, and says when that ends', () => {
    expect(subscriptionStanding(required, facts('past_due', daysAgo(3)), NOW)).toEqual({
      inOrder: true,
      cause: 'past_due',
      // Seven days after it became overdue, three of which have gone.
      offlineAt: new Date(NOW.getTime() + 4 * 86_400_000).toISOString(),
      free: false,
    });
  });

  it('takes the shop offline when the grace period is over — to the minute', () => {
    const justInside = new Date(NOW.getTime() - 7 * 86_400_000 + 60_000).toISOString();
    expect(subscriptionStanding(required, facts('past_due', justInside), NOW).inOrder).toBe(true);
    expect(subscriptionStanding(required, facts('past_due', daysAgo(7)), NOW)).toEqual({
      inOrder: false,
      cause: 'past_due',
      offlineAt: null,
      free: false,
    });
  });

  it('takes the shop offline at once when no grace is given', () => {
    const none = { required: true, graceDays: 0 };
    expect(subscriptionStanding(none, facts('past_due', NOW.toISOString()), NOW).inOrder).toBe(false);
    expect(subscriptionStanding(none, facts('past_due'), NOW).inOrder).toBe(false);
  });

  it('starts the grace now when the date it became overdue was never recorded', () => {
    // Rather than treating a missing date as "long ago" and pulling a shop that was just seen overdue.
    expect(subscriptionStanding(required, facts('past_due'), NOW)).toEqual({
      inOrder: true,
      cause: 'past_due',
      offlineAt: new Date(NOW.getTime() + 7 * 86_400_000).toISOString(),
      free: false,
    });
  });

  it('follows the grace the administrator sets', () => {
    const overdue = facts('past_due', daysAgo(10));
    expect(subscriptionStanding({ required: true, graceDays: 7 }, overdue, NOW).inOrder).toBe(false);
    expect(subscriptionStanding({ required: true, graceDays: 14 }, overdue, NOW).inOrder).toBe(true);
  });
});

describe('a shop’s free period', () => {
  it('lets a shop that never subscribed sell until it ends, and says when that is', () => {
    expect(subscriptionStanding(required, facts('inactive', null, inDays(12)), NOW)).toEqual({
      inOrder: true,
      cause: 'never_subscribed',
      offlineAt: inDays(12),
      free: true,
    });
  });

  it('is followed by the grace days, to subscribe in once it is over — the app offers it only then', () => {
    expect(subscriptionStanding(required, facts('inactive', null, inHours(1)), NOW)).toMatchObject({ inOrder: true, free: true });
    // Ended just now: seven days to subscribe, and nothing free about them.
    expect(subscriptionStanding(required, facts('inactive', null, NOW.toISOString()), NOW)).toEqual({
      inOrder: true,
      cause: 'never_subscribed',
      offlineAt: inDays(7),
      free: false,
    });
    expect(subscriptionStanding(required, facts('inactive', null, daysAgo(3)), NOW).offlineAt).toBe(inDays(4));
  });

  it('then takes the shop offline to the minute, with nothing subscribed', () => {
    const never = { inOrder: false, cause: 'never_subscribed', offlineAt: null, free: false };
    expect(subscriptionStanding(required, facts('inactive', null, daysAgo(7)), NOW)).toEqual(never);
    expect(subscriptionStanding(required, facts('inactive', null, daysAgo(30)), NOW)).toEqual(never);
    // No grace set: offline as the free period ends.
    expect(subscriptionStanding({ required: true, graceDays: 0 }, facts('inactive', null, NOW.toISOString()), NOW)).toEqual(never);
  });

  it('gives the same days to a shop that cancelled during it', () => {
    expect(subscriptionStanding(required, facts('canceled', null, daysAgo(2)), NOW)).toEqual({
      inOrder: true,
      cause: 'canceled',
      offlineAt: inDays(5),
      free: false,
    });
  });

  it('still covers a shop that subscribed and then cancelled before it ended', () => {
    expect(subscriptionStanding(required, facts('canceled', null, inDays(5)), NOW)).toEqual({
      inOrder: true,
      cause: 'canceled',
      offlineAt: inDays(5),
      free: true,
    });
  });

  it('says nothing about a shop that is subscribed: it sells because it pays', () => {
    // Subscribed early: Stripe has it on a trial until the free period ends, which reads as `active`.
    expect(subscriptionStanding(required, facts('active', null, inDays(20)), NOW)).toEqual({
      inOrder: true,
      cause: null,
      offlineAt: null,
      free: false,
    });
  });

  it('is not shortened by a card that fails inside it', () => {
    // Overdue for ten days — past the grace — but the free period has five days left.
    const standing = subscriptionStanding(required, facts('past_due', daysAgo(10), inDays(5)), NOW);
    expect(standing).toEqual({ inOrder: true, cause: 'past_due', offlineAt: inDays(5), free: false });
    // And the grace still applies when it is the later of the two.
    const grace = subscriptionStanding(required, facts('past_due', daysAgo(1), inDays(2)), NOW);
    expect(grace.offlineAt).toBe(inDays(6));
  });

  it('means nothing while the subscription is not required', () => {
    const optional = { required: false, graceDays: 7 };
    expect(subscriptionStanding(optional, facts('inactive', null, inDays(12)), NOW)).toEqual({
      inOrder: true,
      cause: null,
      offlineAt: null,
      free: false,
    });
  });
});

describe('the reminders before a free period ends', () => {
  it('are none until a week is left, one from then, two once two days are left', () => {
    expect(freeRemindersDue(inDays(30), NOW)).toBe(0);
    expect(freeRemindersDue(inHours(7 * 24 + 1), NOW)).toBe(0);
    expect(freeRemindersDue(inDays(7), NOW)).toBe(1);
    expect(freeRemindersDue(inDays(3), NOW)).toBe(1);
    expect(freeRemindersDue(inDays(2), NOW)).toBe(2);
    expect(freeRemindersDue(inHours(1), NOW)).toBe(2);
  });

  it('are none for a shop with no free period, or one that is over', () => {
    expect(freeRemindersDue(null, NOW)).toBe(0);
    expect(freeRemindersDue(undefined, NOW)).toBe(0);
    expect(freeRemindersDue(NOW.toISOString(), NOW)).toBe(0);
    expect(freeRemindersDue(daysAgo(1), NOW)).toBe(0);
  });
});

describe('when a shop that subscribes now is first charged', () => {
  it('is the end of its free period: subscribing early costs none of its free days', () => {
    expect(firstChargeAt(inDays(20), NOW)).toBe(inDays(20));
    expect(firstChargeAt(inHours(49), NOW)).toBe(inHours(49));
  });

  it('is two days out when the period ends sooner than Stripe can defer to — never before the date promised', () => {
    // Stripe refuses a trial ending less than 48 hours away.
    expect(firstChargeAt(inHours(48), NOW)).toBe(inHours(49));
    expect(firstChargeAt(inHours(3), NOW)).toBe(inHours(49));
  });

  it('is at once for a shop with no free period left', () => {
    expect(firstChargeAt(null, NOW)).toBeNull();
    expect(firstChargeAt(undefined, NOW)).toBeNull();
    expect(firstChargeAt(NOW.toISOString(), NOW)).toBeNull();
    expect(firstChargeAt(daysAgo(2), NOW)).toBeNull();
  });
});

describe('a shop with nowhere for its money to go', () => {
  const needsAccount = { required: false, graceDays: 7, payoutRequired: true };
  const ready = (status: SubscriptionFacts['status'], payoutsReady: boolean): SubscriptionFacts => ({
    status,
    pastDueSince: null,
    freeUntil: null,
    payoutsReady,
  });
  const offline = { inOrder: false, cause: 'no_payout_account', offlineAt: null, free: false };

  it('is offline while a payout account is required and it has none — with or without a row', () => {
    expect(subscriptionStanding(needsAccount, null, NOW)).toEqual(offline);
    expect(subscriptionStanding(needsAccount, ready('inactive', false), NOW)).toEqual(offline);
  });

  it('sells once Stripe will pay it, the subscription not being required', () => {
    expect(subscriptionStanding(needsAccount, ready('inactive', true), NOW)).toEqual({
      inOrder: true,
      cause: null,
      offlineAt: null,
      free: false,
    });
  });

  it('is offline for it whatever its subscription — paid up, or on a free period', () => {
    const both = { required: true, graceDays: 7, payoutRequired: true };
    expect(subscriptionStanding(both, ready('active', false), NOW)).toEqual(offline);
    // The free period softens the subscription, not this: there is nothing to wait for but the shop.
    expect(subscriptionStanding(both, { ...ready('inactive', false), freeUntil: inDays(20) }, NOW)).toEqual(offline);
  });

  it('then answers to its subscription like any other shop', () => {
    const both = { required: true, graceDays: 7, payoutRequired: true };
    expect(subscriptionStanding(both, ready('active', true), NOW).inOrder).toBe(true);
    expect(subscriptionStanding(both, ready('inactive', true), NOW)).toMatchObject({ inOrder: false, cause: 'never_subscribed' });
    expect(subscriptionStanding(both, { ...ready('inactive', true), freeUntil: inDays(20) }, NOW)).toMatchObject({
      inOrder: true,
      free: true,
    });
  });

  it('means nothing while a payout account is not required', () => {
    const neither = { required: false, graceDays: 7, payoutRequired: false };
    expect(subscriptionStanding(neither, ready('inactive', false), NOW).inOrder).toBe(true);
    expect(subscriptionStanding({ required: false, graceDays: 7 }, null, NOW).inOrder).toBe(true);
  });
});
