/**
 * Points Sougouba's rules — the client brief (août 2026, "Portefeuille Points
 * Sougouba"), ported from the mobile app's `data/loyalty.ts`.
 *
 * The one structural change from that file: every rate is a **parameter** here
 * rather than a module constant. The brief puts these under an administrator's
 * control ("modifier les règles"), and `platform_settings` is where they now
 * live, so the rules have to be able to read a rate that changed this morning.
 * The mobile app's constants stay as the defaults an offline preview uses.
 *
 * Pure and dependency-free, like `orders/pricing.ts` and for the same reason:
 * these are the figures a shopper sees on their points screen, and they need to
 * be testable against the exact numbers the app renders.
 */

/** The subset of `platform_settings` these rules read. */
export interface LoyaltyRates {
  /** 1 $ of eligible spend = this many points. */
  pointsPerCad: number;
  /** This many points = 1 $ of discount. */
  pointsPerCadRedeemed: number;
  /** A points discount can cover at most this share of the order's subtotal. */
  maxRedemptionShare: number;
  /** Points earned on a given day expire this many months later. */
  pointsExpiryMonths: number;
  /** What both sides of a qualifying referral earn. */
  referralRewardPoints: number;
  /** The referred friend's first order must clear this, before tax and delivery. */
  referralMinFirstOrderCad: number;
  doublePointsActive: boolean;
  doublePointsStartsAt: Date | null;
  doublePointsEndsAt: Date | null;
}

/** The mobile app's own constants, used when no settings row has been read yet. */
export const DEFAULT_LOYALTY_RATES: LoyaltyRates = {
  pointsPerCad: 1,
  pointsPerCadRedeemed: 100,
  maxRedemptionShare: 0.2,
  pointsExpiryMonths: 12,
  referralRewardPoints: 300,
  referralMinFirstOrderCad: 60,
  doublePointsActive: false,
  doublePointsStartsAt: null,
  doublePointsEndsAt: null,
};

/**
 * Whether a "journée points doublés" is running right now.
 *
 * The mock had this as a hardcoded `false` with a comment saying the button
 * belonged to a back office. It is now a real toggle *plus a window*, and the
 * window is the point: an admin who flips the switch for a Saturday promotion
 * should not have to remember to flip it back on Sunday. A switch left on by
 * accident doubles every point the platform issues, indefinitely.
 *
 * Both bounds are optional. Set with no window, the toggle behaves exactly like
 * the old boolean.
 */
export function isDoublePointsActive(rates: LoyaltyRates, now: Date = new Date()): boolean {
  if (!rates.doublePointsActive) return false;
  if (rates.doublePointsStartsAt && now < rates.doublePointsStartsAt) return false;
  if (rates.doublePointsEndsAt && now >= rates.doublePointsEndsAt) return false;
  return true;
}

/**
 * What a delivered order is worth in points.
 *
 * Charged on `subtotalCad` alone — the brief is explicit that points are never
 * earned on tax, delivery, tips or service fees, and the subtotal is the one
 * figure on an order that excludes all four. Floored: a shopper does not earn a
 * fractional point on the cents.
 */
export function pointsEarnedFor(subtotalCad: number, rates: LoyaltyRates, now: Date = new Date()): number {
  const base = Math.floor(Math.max(0, subtotalCad) * rates.pointsPerCad);
  return isDoublePointsActive(rates, now) ? base * 2 : base;
}

/** When points earned now stop counting. */
export function pointsExpiryFrom(at: Date, rates: LoyaltyRates): Date {
  const expiry = new Date(at);
  expiry.setMonth(expiry.getMonth() + rates.pointsExpiryMonths);
  return expiry;
}

/** Whether an order clears the referral programme's minimum, before tax and delivery. */
export function qualifiesForReferralReward(subtotalCad: number, rates: LoyaltyRates): boolean {
  return subtotalCad >= rates.referralMinFirstOrderCad;
}

/** One line of the points ledger, as `liveBalance` reads it. */
export interface LedgerMovement {
  points: number;
  reason: 'order_delivered' | 'referral_referrer' | 'referral_referred' | 'redeemed' | 'order_refunded' | string;
  orderId: string | null;
  createdAt: string;
  /** Null for a movement that does not expire: every debit, and points given back by a cancellation. */
  expiresAt: string | null;
}

/** Points that came in together and expire together, and how much of them is left. */
interface Lot {
  orderId: string | null;
  remaining: number;
  expiresAt: number | null;
}

/**
 * What a customer can spend right now.
 *
 * Not the sum of the ledger. Points expire, the points spent from them do not,
 * and adding the two up handed every customer a negative balance a year after
 * they had spent anything: earn 100, spend 50, and once the 100 expired the
 * balance read −50 — fifty points owed for having used the program. Spending
 * really consumes points, and it consumes the oldest first:
 *
 * - every credit is a **lot** that expires on its own date;
 * - a debit takes from the lots still alive at that moment, soonest to expire
 *   first — except a refund's reversal, which takes back the very points that
 *   order earned before touching any other;
 * - points a cancellation gives back return to the lots they were taken from,
 *   with those lots' own expiry, so spending and cancelling cannot turn points
 *   about to lapse into points that never do;
 * - a debit nothing can cover — the points of a refunded order, already spent —
 *   is a debt, paid off by whatever is earned next. That is the one case where
 *   the balance is honestly below zero.
 *
 * What is left in the lots still alive, less any debt, is the balance. An
 * expired lot only ever loses what was not spent from it.
 */
export function liveBalance(movements: readonly LedgerMovement[], now: Date = new Date()): number {
  const at = (iso: string | null) => (iso === null ? null : Date.parse(iso));
  const alive = (lot: Lot, moment: number) => lot.remaining > 0 && (lot.expiresAt === null || lot.expiresAt > moment);
  // Soonest to expire first; points that never expire are spent last.
  const bySoonest = (a: Lot, b: Lot) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity);

  const lots: Lot[] = [];
  /** Which lots each order's redemption drew from, so a cancellation can put the points back. */
  const drawnFor = new Map<string, { lot: Lot; points: number }[]>();
  let debt = 0;

  // Oldest first; at the same instant, what came in before what went out —
  // a credit and a debit written together must not read as a debt.
  const ordered = [...movements].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || Number(b.points > 0) - Number(a.points > 0)
  );
  for (const movement of ordered) {
    const moment = Date.parse(movement.createdAt);

    if (movement.points > 0) {
      let incoming = movement.points;

      // A cancellation giving back what its order spent: to the lots it came from.
      const drawn = movement.orderId ? drawnFor.get(movement.orderId) : undefined;
      if (movement.reason === 'order_refunded' && drawn) {
        for (const take of drawn) {
          const back = Math.min(take.points, incoming);
          take.lot.remaining += back;
          take.points -= back;
          incoming -= back;
          if (incoming === 0) break;
        }
      }
      if (incoming === 0) continue;

      // What is still owed is paid first.
      const repaid = Math.min(debt, incoming);
      debt -= repaid;
      incoming -= repaid;
      if (incoming > 0) lots.push({ orderId: movement.orderId, remaining: incoming, expiresAt: at(movement.expiresAt) });
      continue;
    }

    let owed = -movement.points;
    const draws: { lot: Lot; points: number }[] = [];
    const draw = (lot: Lot) => {
      const taken = Math.min(lot.remaining, owed);
      if (taken <= 0) return;
      lot.remaining -= taken;
      owed -= taken;
      draws.push({ lot, points: taken });
    };

    // A refund takes back what that very order earned, before anything else.
    if (movement.reason === 'order_refunded' && movement.orderId) {
      for (const lot of lots) if (lot.orderId === movement.orderId && alive(lot, moment)) draw(lot);
    }
    for (const lot of lots.filter((l) => alive(l, moment)).sort(bySoonest)) {
      if (owed === 0) break;
      draw(lot);
    }
    debt += owed;
    if (movement.reason === 'redeemed' && movement.orderId) drawnFor.set(movement.orderId, draws);
  }

  const nowMs = now.getTime();
  return lots.reduce((sum, lot) => (alive(lot, nowMs) ? sum + lot.remaining : sum), 0) - debt;
}
