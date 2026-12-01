/**
 * What a run interrupted by a breakdown pays the courier who started it
 * (migration 0088): the distance done.
 *
 * The run was agreed at a fare for the road from the shop to the customer,
 * plus — where it is paid — the leg to the shop. The leg to the shop was
 * ridden whole, so it is paid whole. The fare is paid in the proportion of the
 * road done: 3 km of 5 is three fifths of it. No tip: that goes to the courier
 * who hands the order over.
 *
 * Never more than the run would have paid, and never less than nothing — a
 * position reported past the customer's door, or on the wrong side of the
 * shop, changes neither.
 */
export interface InterruptedRun {
  /** What the run was to pay before any tip: the fare plus the leg to the shop. */
  earningsCad: number;
  /** The part of it that is the leg to the shop. 0 where that leg is not paid. */
  pickupPayCad: number;
  /** The road from the shop to the customer the fare was worked out on. */
  distanceKm: number;
}

export function distanceDonePay(run: InterruptedRun, doneKm: number): { doneKm: number; payCad: number } {
  const pickupPay = Math.max(run.pickupPayCad, 0);
  const fare = Math.max(run.earningsCad - pickupPay, 0);
  const total = Math.max(run.distanceKm, 0);
  const done = Math.min(Math.max(Number.isFinite(doneKm) ? doneKm : 0, 0), total);
  // A run with no distance on record cannot be divided: the fare is owed.
  const share = total > 0 ? done / total : 1;
  return { doneKm: round2(done), payCad: round2(pickupPay + fare * share) };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
