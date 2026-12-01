import { randomInt } from 'node:crypto';

/**
 * What a livreur earns on a run, how long a leg takes, and the four digits at
 * the door.
 *
 * Ports of `data/courierPay.ts` and `data/delivery.ts` — with one deliberate
 * break from the original, `deliveryPin`, documented below.
 */

// ── pay (`data/courierPay.ts`) ──────────────────────────────────────────────

/**
 * ⚠️ **Placeholder rates, still unconfirmed with the client** — the CDC fixes
 * the merchant side (12 % + 70 $/month) but says nothing about courier pay, so
 * the shape here is the industry-standard one (flat pickup fee + per-km +
 * per-minute + tip passed through) and the numbers are the mock's.
 *
 * The rates are the back office's (`platform_settings.courier_*`, migration
 * 0078). These are the defaults only — the columns' own, and what a fare falls
 * back to when the stored ones cannot be read.
 */
export const BASE_FARE_CAD = 3.5;
export const PER_KM_CAD = 0.9;
/**
 * Per minute of the shop-to-shopper leg — the industry's third term, for slow
 * runs in traffic. 0 until a rate is set in the back office.
 */
export const PER_MIN_CAD = 0;

/** What a run pays, before the tip: a flat part, a part per kilometre, a part per minute. */
export interface CourierRates {
  baseFareCad: number;
  perKmCad: number;
  perMinCad: number;
}

export const DEFAULT_COURIER_RATES: CourierRates = { baseFareCad: BASE_FARE_CAD, perKmCad: PER_KM_CAD, perMinCad: PER_MIN_CAD };

/** The rates as stored, each falling back to its default when it is not a price. */
export function courierRatesOf(input: { courierBaseFareCad?: unknown; courierPerKmCad?: unknown; courierPerMinCad?: unknown }): CourierRates {
  const rate = (value: unknown, fallback: number) => {
    const n = value === null || value === undefined || value === '' ? NaN : Number(value);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    baseFareCad: rate(input.courierBaseFareCad, BASE_FARE_CAD),
    perKmCad: rate(input.courierPerKmCad, PER_KM_CAD),
    perMinCad: rate(input.courierPerMinCad, PER_MIN_CAD),
  };
}

/**
 * Shop-to-shopper only: its road kilometres (the order's route) and minutes.
 * The leg to the shop is paid apart, when it is paid — `pickupLegPay`.
 */
export function courierFare(distanceKm: number, minutes = 0, rates: CourierRates = DEFAULT_COURIER_RATES): number {
  return round2(rates.baseFareCad + Math.max(0, distanceKm) * rates.perKmCad + Math.max(0, minutes) * rates.perMinCad);
}

/**
 * How much of the leg to the shop is paid, at most (client's figure,
 * 2026-12-01). A courier 15 km away is who is left when nobody nearer takes
 * the run: past this distance the leg costs Sougouba what it costs from here,
 * so one order nobody wants cannot cost several deliveries' worth.
 *
 * The figure is the back office's (`platform_settings.courier_pickup_max_km`,
 * migration 0081). This is the default only — the column's own, and what a
 * leg is capped at when the stored one cannot be read.
 */
export const MAX_PAID_PICKUP_KM = 5;

/** The kilometres of the leg to the shop that are paid: all of them, up to the ceiling. */
export function paidPickupKm(distanceKm: number, maxKm = MAX_PAID_PICKUP_KM): number {
  return Math.min(Math.max(0, distanceKm), Math.max(0, maxKm));
}

/**
 * What the leg to the shop pays, on top of the fare: its road kilometres and
 * its minutes at the fare's own rates, without the flat part — that is paid
 * once per run (migration 0080).
 *
 * Up to `maxKm`, the back office's ceiling: a longer leg pays that many
 * kilometres, and its minutes in the same proportion — what it would pay from
 * that distance.
 *
 * Sougouba's cost, never the shopper's: nobody knows who will carry an order,
 * or from where, when it is paid for. Whether the leg is paid at all is
 * `pickupLegPaid` (`orders/pricing.ts`).
 */
export function pickupLegPay(
  distanceKm: number,
  minutes = 0,
  rates: CourierRates = DEFAULT_COURIER_RATES,
  maxKm = MAX_PAID_PICKUP_KM
): number {
  const km = Math.max(0, distanceKm);
  const paidKm = paidPickupKm(km, maxKm);
  const paidMin = Math.max(0, minutes) * (km > paidKm ? paidKm / km : 1);
  return round2(paidKm * rates.perKmCad + paidMin * rates.perMinCad);
}

/**
 * The tip is not revenue the platform touches: it is added after the fare and
 * carries no commission, which is why it is added here rather than folded into
 * the fare.
 */
export function courierEarnings(distanceKm: number, tipCad = 0, minutes = 0, rates: CourierRates = DEFAULT_COURIER_RATES): number {
  return round2(courierFare(distanceKm, minutes, rates) + Math.max(0, tipCad));
}

/**
 * A run's pay from a fare already decided — the one kept on the order when it
 * was placed (`orders.courier_fare_cad`) — and the tip.
 */
export function earningsOnFare(fareCad: number, tipCad = 0): number {
  return round2(Math.max(0, fareCad) + Math.max(0, tipCad));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// ── travel time (`data/delivery.ts`) ────────────────────────────────────────

export type VehicleType = 'bike' | 'scooter' | 'car';

/**
 * Average door-to-door speed in city traffic, not top speed.
 *
 * A car is barely faster than a scooter across Montréal once parking and lights
 * are counted, and on a short run it is often slower — which is why the numbers
 * sit closer together than a spec sheet would suggest.
 */
export const VEHICLE_SPEED_KMH: Record<VehicleType, number> = {
  bike: 15,
  scooter: 25,
  car: 22,
};

/** How long a leg takes, in whole minutes. Never zero — arriving instantly reads as broken. */
export function legDurationMin(distanceKm: number, vehicle: VehicleType): number {
  const hours = Math.max(0, distanceKm) / VEHICLE_SPEED_KMH[vehicle];
  return Math.max(1, Math.round(hours * 60));
}

/**
 * A leg in minutes for this courier — to the shop, or from it to the shopper:
 * Mapbox's driving time for a car or a scooter, which ride the same roads; the
 * vehicle's speed for a bike, which does not, or when Mapbox gave no time.
 */
export function legMinutes(distanceKm: number, vehicle: VehicleType, drivingMin?: number | null): number {
  if (vehicle !== 'bike' && drivingMin != null && drivingMin > 0) return drivingMin;
  return legDurationMin(distanceKm, vehicle);
}

// ── the PIN ─────────────────────────────────────────────────────────────────

/**
 * The four digits the shopper reads out at the door.
 *
 * **This is the one place Phase 5 deliberately refuses to port the mock.**
 * `data/delivery.ts` derives its PIN from the order id (`hashString('pin:' +
 * orderId) % 10000`) and its own doc comment is candid about what that means:
 * "It is a hand-off token, not a secret — anyone holding the order can compute
 * it." That was fine when both ends needed to compute the same number with no
 * server between them. It is not fine now: the order id travels in URLs, in
 * push payloads and in the merchant's own dashboard, so a derived PIN proves
 * nothing about who is standing at the door.
 *
 * Generated once at courier assignment, stored on `order_deliveries`, and
 * verified server-side at completion. `randomInt` rather than `Math.random`:
 * this is a credential, and a predictable PRNG for a credential is the same
 * bug in a different costume.
 */
export function generateDeliveryPin(): string {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

/**
 * Constant-time-ish comparison of two PINs.
 *
 * Four digits is a small space, so this is not the main defence — the endpoint
 * rate-limits and the courier must already own the run. It costs nothing to
 * avoid leaking position-of-first-difference through timing, so it is done.
 */
export function pinMatches(expected: string, provided: string): boolean {
  if (expected.length !== provided.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}
