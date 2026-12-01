import { BASE_FARE_CAD, PER_KM_CAD } from './courierPay';
import { distanceKm } from './utils/geo';
import type { LatLng } from './types';

/**
 * What the shopper pays for delivery, decided by Sougouba rather than by the
 * shop.
 *
 * Shops used to set their own `deliveryFeeCad`, which made the same three
 * kilometres cost 2,99 $ from one grocery and 4,99 $ from its neighbour — and
 * it was never the shop's cost to price anyway: every courier is Sougouba's.
 * The fee is now a function of one thing, the distance the platform has to
 * cover.
 *
 * Lives in `data/` rather than `lib/` for the reason `data/taxes.ts` states: the
 * seed builder and the mock API both price orders, and `data/` must not import
 * from `lib/`.
 *
 * Bands rather than a per-kilometre rate, the way Uber Eats and DoorDash quote
 * it: a shopper comparing two shops can hold five numbers in their head, and a
 * band absorbs the error in an FSA-centroid distance (see `lib/postalGeo.ts`)
 * where a continuous rate would turn that error straight into cents.
 *
 * The bands are the back office's (`GET /delivery/fees`, migration 0076), and
 * so is the choice between them and the courier's fare (`DeliveryFeeMode`,
 * below): screens read both through `useDeliveryPricing`. This table is only
 * what the app shows until the server answers, or when it cannot.
 */
export interface DeliveryTier {
  /** Upper bound of the band, in kilometres, inclusive. */
  maxKm: number;
  feeCad: number;
}

export const DELIVERY_TIERS: DeliveryTier[] = [
  { maxKm: 2, feeCad: 2.99 },
  { maxKm: 5, feeCad: 3.99 },
  { maxKm: 8, feeCad: 5.49 },
  { maxKm: 12, feeCad: 6.99 },
  { maxKm: Infinity, feeCad: 8.99 },
];

/** What a shop's card advertises before the app knows where the shopper is. */
export const MIN_DELIVERY_FEE_CAD = DELIVERY_TIERS[0].feeCad;

/**
 * The bands as the server sends them — the last with `maxKm: null`, no limit —
 * or the defaults when they do not make a grid the app can price on.
 */
export function deliveryTiersOf(raw: unknown): DeliveryTier[] {
  if (!Array.isArray(raw) || raw.length === 0) return DELIVERY_TIERS;
  const tiers: DeliveryTier[] = [];
  for (const [i, item] of raw.entries()) {
    const last = i === raw.length - 1;
    const maxKm = item?.maxKm === null || item?.maxKm === undefined ? Infinity : Number(item.maxKm);
    const feeCad = Number(item?.feeCad);
    if (!Number.isFinite(feeCad) || feeCad < 0) return DELIVERY_TIERS;
    if (last ? maxKm !== Infinity : !(Number.isFinite(maxKm) && maxKm > 0)) return DELIVERY_TIERS;
    if (i > 0 && !(maxKm > tiers[i - 1].maxKm)) return DELIVERY_TIERS;
    tiers.push({ maxKm, feeCad });
  }
  return tiers;
}

/**
 * A negative or NaN distance is a bug upstream, not a free delivery — it falls
 * into the first band rather than pricing at zero.
 */
export function deliveryFeeFor(km: number, tiers: DeliveryTier[] = DELIVERY_TIERS): number {
  const safe = Number.isFinite(km) ? Math.max(0, km) : 0;
  return (tiers.find((tier) => safe <= tier.maxKm) ?? tiers.at(-1)!).feeCad;
}

// ── the two ways a delivery is priced ───────────────────────────────────────

/**
 * How the shopper's delivery fee is worked out — the back office's switch
 * (`GET /delivery/fees`, migration 0078):
 *
 * - `bands`: a fixed fee per band of road distance, the table above.
 * - `courier_fare`: the fee is the courier's own fare — a flat part, a part per
 *   road kilometre, a part per minute of driving. The shopper pays what the
 *   courier is paid.
 */
export type DeliveryFeeMode = 'bands' | 'courier_fare';

/** What a run pays the courier before the tip — and the shopper's price when the fee is the courier's fare. */
export interface CourierRates {
  baseFareCad: number;
  perKmCad: number;
  perMinCad: number;
}

export interface DeliveryPricing {
  mode: DeliveryFeeMode;
  tiers: DeliveryTier[];
  rates: CourierRates;
  /**
   * Whether a courier is also paid, at those rates, for the leg to the shop —
   * the server's rule (migration 0080): yes while the fee is by bands.
   */
  pickupLegPaid: boolean;
  /** The most kilometres of that leg that are paid; null when the server names no limit. */
  pickupLegMaxKm: number | null;
}

/** What the app shows until the server answers, or when it cannot: the bands, and the rates it was built with. */
export const DEFAULT_DELIVERY_PRICING: DeliveryPricing = {
  mode: 'bands',
  tiers: DELIVERY_TIERS,
  rates: { baseFareCad: BASE_FARE_CAD, perKmCad: PER_KM_CAD, perMinCad: 0 },
  // Not promised until the server says so: one from before the rule does not pay it.
  pickupLegPaid: false,
  pickupLegMaxKm: null,
};

/** The server's answer as the app reads it. A server from before the switch sends the bands alone: `bands`, default rates. */
export function deliveryPricingOf(raw: unknown): DeliveryPricing {
  const body = (raw ?? {}) as {
    mode?: unknown;
    tiers?: unknown;
    rates?: Record<string, unknown> | null;
    pickupLegPaid?: unknown;
    pickupLegMaxKm?: unknown;
  };
  const maxKm = typeof body.pickupLegMaxKm === 'number' && body.pickupLegMaxKm > 0 ? body.pickupLegMaxKm : null;
  const rate = (value: unknown, fallback: number) => {
    const n = value === null || value === undefined || value === '' ? NaN : Number(value);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const defaults = DEFAULT_DELIVERY_PRICING.rates;
  return {
    mode: body.mode === 'courier_fare' ? 'courier_fare' : 'bands',
    tiers: deliveryTiersOf(body.tiers),
    rates: {
      baseFareCad: rate(body.rates?.baseFareCad, defaults.baseFareCad),
      perKmCad: rate(body.rates?.perKmCad, defaults.perKmCad),
      perMinCad: rate(body.rates?.perMinCad, defaults.perMinCad),
    },
    pickupLegPaid: body.pickupLegPaid === true,
    pickupLegMaxKm: maxKm,
  };
}

/**
 * The sentence a courier reads about the leg to the shop — with its limit when
 * the server names one — or null when that leg is not paid. As a key and its
 * values, for the screen to translate: `data/` does not import from `lib/`.
 */
export function pickupLegNote(
  pricing: DeliveryPricing
): { key: 'courier.pickupLegPaid' } | { key: 'courier.pickupLegPaidUpTo'; params: { km: string } } | null {
  if (!pricing.pickupLegPaid) return null;
  return pricing.pickupLegMaxKm == null
    ? { key: 'courier.pickupLegPaid' }
    : { key: 'courier.pickupLegPaidUpTo', params: { km: String(pricing.pickupLegMaxKm).replace('.', ',') } };
}

/** A car's door-to-door pace in the city — the server's own guess when the road route does not answer. */
const CITY_KMH = 25;

/**
 * The app's own figure for a delivery, shown only until the server's quote
 * answers (`POST /orders/delivery-quote`) — the server's is the one charged.
 * `minutes` is the driving time when the app has it; guessed from the distance
 * otherwise.
 */
export function deliveryFeeEstimate(roadKm: number, pricing: DeliveryPricing = DEFAULT_DELIVERY_PRICING, minutes?: number): number {
  if (pricing.mode !== 'courier_fare') return deliveryFeeFor(roadKm, pricing.tiers);
  const km = Number.isFinite(roadKm) ? Math.max(0, roadKm) : 0;
  const min = minutes ?? Math.max(1, Math.round((km / CITY_KMH) * 60));
  const { baseFareCad, perKmCad, perMinCad } = pricing.rates;
  return Math.round((baseFareCad + km * perKmCad + Math.max(0, min) * perMinCad) * 100) / 100;
}

/** The least a delivery can cost — what a shop's card advertises before the app knows where the shopper is. */
export function minDeliveryFee(pricing: DeliveryPricing = DEFAULT_DELIVERY_PRICING): number {
  return pricing.mode === 'courier_fare' ? pricing.rates.baseFareCad : Math.min(...pricing.tiers.map((tier) => tier.feeCad));
}

/** The one call sites make: two points in, a fee out. */
export function deliveryFeeBetween(from: LatLng, to: LatLng): number {
  return deliveryFeeFor(distanceKm(from, to));
}

/**
 * How much longer the road is than the straight line on the island of
 * Montréal, roughly — the server's own fallback (`api/src/geo/route.ts`).
 * The app only uses it for the moment before the server's road route answers.
 */
export const ROAD_FACTOR = 1.35;

/** The road distance guessed from the straight line, while the server's route is on its way. */
export function estimatedRoadKm(from: LatLng, to: LatLng): number {
  return distanceKm(from, to) * ROAD_FACTOR;
}
