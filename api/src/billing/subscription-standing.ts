/**
 * Whether an approved shop may sell: its monthly subscription (CDC addendum
 * v1.1, §05), and before that, whether there is anywhere to send its money.
 *
 * One pure function, because this answer is given in four places that must
 * never disagree: the pass that takes shops offline and brings them back, the
 * merchant's screens, the back office, and the count an administrator is shown
 * before switching the rule on.
 *
 * The rule, in full:
 * - **No payout account, while one is required** — not in order, whatever else
 *   is true. A shop that sells without one leaves the platform holding money
 *   it has no way to pay out; no free period softens that, because there is
 *   nothing to wait for but the shop itself.
 * - While the subscription is **not required**, every shop is in order.
 * - **Subscribed and paid** — in order.
 * - **Within its free period** — in order, whatever its subscription: a shop is
 *   given a first stretch of selling before it is asked to pay (`freeUntil`).
 * - **A renewal failed** — still in order for `graceDays` from the moment the
 *   subscription became overdue, while Stripe retries the card; not after.
 * - **Free period just over**, nothing subscribed — still in order for
 *   `graceDays` after it ends. In the app the subscription is bought through
 *   Apple or Google, who charge on the day of purchase, so the app offers it
 *   only once the free period is over (no merchant pays for a free day); these
 *   days are the time to do it without the shop going offline at midnight.
 * - **Never subscribed**, or **the subscription has ended**, with the free
 *   period and the days after it over — not in order.
 */

/** The standings `merchant_subscriptions.status` holds — see `localStatus`. */
type SubscriptionStatus = 'inactive' | 'active' | 'past_due' | 'canceled';

export interface SubscriptionRule {
  /** False while the administrator has not required the subscription — or this deploy cannot bill one. */
  required: boolean;
  /** Days a shop keeps selling after its subscription first becomes overdue. */
  graceDays: number;
  /**
   * True while a shop must have an active payout account to sell — an
   * administrator's setting, separate from the subscription and in force
   * whether or not the subscription is.
   */
  payoutRequired?: boolean;
}

/** What is known about one shop's subscription. Null for a shop that never opened one. */
export interface SubscriptionFacts {
  status: SubscriptionStatus;
  /** When the subscription was first seen overdue; null while it is not. */
  pastDueSince: string | null;
  /**
   * The end of the shop's free period: until then it sells without having
   * paid. Null for a shop that was never given one. A date, not a number of
   * days, because it is a promise made to the merchant — changing the length
   * in the settings must not move a date a shop was already told.
   */
  freeUntil?: string | null;
  /**
   * Stripe will pay this shop: its payout account exists and is active, as of
   * the last time Stripe was asked. Absent or false for a shop that never
   * opened Stripe's form, left it unfinished, or is still being verified.
   */
  payoutsReady?: boolean;
}

/**
 * Why a shop is not in order — or, for `past_due` within the grace, why it
 * soon will not be. `no_payout_account` is the one that is not about the
 * subscription: the shop has nowhere for its money to go.
 */
export type SubscriptionCause = 'never_subscribed' | 'past_due' | 'canceled' | 'no_payout_account';

export interface SubscriptionStanding {
  /** The shop may sell. */
  inOrder: boolean;
  cause: SubscriptionCause | null;
  /**
   * In order for now, but not for good: when the shop goes offline unless it
   * pays — the end of the grace after a failed renewal, or of the free period
   * for a shop that has not subscribed. Null otherwise.
   */
  offlineAt: string | null;
  /** True when what keeps the shop selling is its free period: it has not paid, and is not asked to yet. */
  free: boolean;
}

const IN_ORDER: SubscriptionStanding = { inOrder: true, cause: null, offlineAt: null, free: false };

const DAY_MS = 24 * 60 * 60 * 1000;

export function subscriptionStanding(
  rule: SubscriptionRule,
  facts: SubscriptionFacts | null,
  now: Date
): SubscriptionStanding {
  // First, and whatever the subscription says: money that could not be paid out must not be taken.
  if (rule.payoutRequired && !facts?.payoutsReady) {
    return { inOrder: false, cause: 'no_payout_account', offlineAt: null, free: false };
  }
  if (!rule.required) return IN_ORDER;

  const freeUntil = facts?.freeUntil ? new Date(facts.freeUntil).getTime() : null;
  const free = freeUntil !== null && now.getTime() < freeUntil;
  /** The days after the free period, to subscribe in: null for a shop that never had one, or once they are over. */
  const afterFreeUntil = freeUntil === null ? null : freeUntil + rule.graceDays * DAY_MS;
  const subscribeBy = (cause: SubscriptionCause): SubscriptionStanding | null =>
    afterFreeUntil !== null && now.getTime() < afterFreeUntil
      ? { inOrder: true, cause, offlineAt: new Date(afterFreeUntil).toISOString(), free: false }
      : null;
  /** Selling on the free period alone: nothing paid, and when that stops. */
  const onFreePeriod = (cause: SubscriptionCause): SubscriptionStanding => ({
    inOrder: true,
    cause,
    offlineAt: new Date(freeUntil as number).toISOString(),
    free: true,
  });

  switch (facts?.status) {
    case 'active':
      return IN_ORDER;
    case 'past_due': {
      // No date recorded yet means it was only just seen overdue: the grace
      // starts now rather than having silently run out.
      const since = facts.pastDueSince ? new Date(facts.pastDueSince).getTime() : now.getTime();
      // Whichever is later: a card that fails inside the free period does not shorten it.
      const deadline = Math.max(since + rule.graceDays * DAY_MS, freeUntil ?? 0);
      return now.getTime() < deadline
        ? { inOrder: true, cause: 'past_due', offlineAt: new Date(deadline).toISOString(), free: false }
        : { inOrder: false, cause: 'past_due', offlineAt: null, free: false };
    }
    case 'canceled':
      if (free) return onFreePeriod('canceled');
      return subscribeBy('canceled') ?? { inOrder: false, cause: 'canceled', offlineAt: null, free: false };
    default:
      if (free) return onFreePeriod('never_subscribed');
      return subscribeBy('never_subscribed') ?? { inOrder: false, cause: 'never_subscribed', offlineAt: null, free: false };
  }
}

// ── the free period's side questions ────────────────────────────────────────

/** When a shop that has not subscribed goes offline: its free period's end, plus the days given to subscribe. */
export function offlineAfterFree(freeUntil: string, graceDays: number): string {
  return new Date(new Date(freeUntil).getTime() + graceDays * DAY_MS).toISOString();
}

/**
 * How long before its end a shop is reminded that its free period is ending:
 * a week ahead, then two days ahead. In days, soonest last.
 */
export const FREE_PERIOD_REMINDERS = [7, 2] as const;

/**
 * How many of the reminders are due by now, for a free period ending at
 * `freeUntil`: 0 before the first, 1 once a week or less is left, 2 once two
 * days or less are. Compared with how many were already sent, by the caller.
 * 0 once the period is over — there is nothing left to warn about.
 */
export function freeRemindersDue(freeUntil: string | null | undefined, now: Date): number {
  if (!freeUntil) return 0;
  const left = new Date(freeUntil).getTime() - now.getTime();
  if (left <= 0) return 0;
  return FREE_PERIOD_REMINDERS.filter((days) => left <= days * DAY_MS).length;
}

/**
 * Stripe's hosted checkout refuses a trial that ends less than 48 hours away.
 * An hour more than that, so a session created at the limit is not refused for
 * a clock a few seconds apart from Stripe's.
 */
const SHORTEST_DEFERRAL_MS = 49 * 60 * 60 * 1000;

/**
 * When a shop subscribing now would first be charged: the end of its free
 * period, so that subscribing early costs it none of its free days. Null,
 * meaning at once, when it has no free period left.
 *
 * A shop that subscribes in the last two days of its free period is charged
 * two days from now rather than at the period's end, which Stripe would
 * refuse as too close: it is never charged *before* the date it was promised.
 */
export function firstChargeAt(freeUntil: string | null | undefined, now: Date): string | null {
  if (!freeUntil) return null;
  const end = new Date(freeUntil).getTime();
  if (end <= now.getTime()) return null;
  return new Date(Math.max(end, now.getTime() + SHORTEST_DEFERRAL_MS)).toISOString();
}
