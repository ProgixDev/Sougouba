/**
 * What an order is worth — the server's answer, not the checkout screen's.
 *
 * Every function here is a port of a file the mobile app already ships and the
 * seed builder already agrees with: `data/taxes.ts`, `data/deliveryPricing.ts`,
 * `data/utils/geo.ts` and the redemption half of `data/loyalty.ts`. They are
 * copied rather than reinvented because the app still computes an optimistic
 * preview at checkout, and a receipt that disagrees with what was charged is
 * the one bug a marketplace cannot explain away.
 *
 * Pure and dependency-free on purpose: no database, no Stripe, no Nest. That is
 * what lets the rules be tested against the exact figures the app renders.
 */
import { courierFare, courierRatesOf, MAX_PAID_PICKUP_KM, type CourierRates } from '../courier/courier-pay.js';

// ── money ───────────────────────────────────────────────────────────────────

/** Money is summed from floats, so round once at each boundary. */
export function roundCad(value: number): number {
  return Math.round(value * 100) / 100;
}

// ── Québec sales tax (`data/taxes.ts`) ──────────────────────────────────────

export const GST_RATE = 0.05;
export const QST_RATE = 0.09975;

export interface OrderTaxes {
  gstCad: number;
  qstCad: number;
}

/**
 * TPS (federal) and TVQ (provincial) on the products only — the delivery fee is
 * added afterwards, untaxed. Both come off the same base rather than
 * compounding: Québec de-harmonised TVQ in 2013, so it is no longer levied on
 * top of the TPS. Confirmed against the CDC addendum, which states both rates.
 */
export function taxesOn(subtotalCad: number): OrderTaxes {
  return {
    gstCad: roundCad(subtotalCad * GST_RATE),
    qstCad: roundCad(subtotalCad * QST_RATE),
  };
}

/** The one place the bottom line is computed, before any points discount. */
export function orderTotal(subtotalCad: number, taxes: OrderTaxes, deliveryFeeCad: number): number {
  return roundCad(subtotalCad + taxes.gstCad + taxes.qstCad + deliveryFeeCad);
}

// ── distance (`data/utils/geo.ts`) ──────────────────────────────────────────

export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;

/**
 * Great-circle distance in kilometres — as the crow flies, not as the courier
 * drives; on the island of Montréal the two differ by roughly a third.
 *
 * No longer what a delivery is priced on: since 2026-11-30 the fee is drawn on
 * the road route (`priceOrder`'s `deliveryRoute`, from `GeoService.routeBetween`).
 * Kept for the tests, the seed, and as the fallback's base.
 */
export function distanceKm(from: LatLng, to: LatLng): number {
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const a = Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

// ── delivery fee (`data/deliveryPricing.ts`) ────────────────────────────────

/**
 * How the shopper's delivery fee is worked out — the back office's switch
 * (`platform_settings.delivery_fee_mode`, migration 0078):
 *
 * - `bands`: a fixed fee per band of road distance (`DELIVERY_TIERS`). The
 *   courier is paid their fare whatever the fee was; Sougouba covers the gap.
 * - `courier_fare`: the fee **is** the courier's fare — a flat part, a part per
 *   road kilometre, a part per minute of driving with traffic
 *   (`courier-pay.ts`). The courier receives what the shopper paid.
 */
export type DeliveryFeeMode = 'bands' | 'courier_fare';

export const DELIVERY_FEE_MODES: DeliveryFeeMode[] = ['bands', 'courier_fare'];

/**
 * Whether a courier is also paid for the leg to the shop (`pickupLegPay`,
 * migration 0080). Only while the fee is by bands: Sougouba pays that leg, and
 * when the shopper pays the courier's fare the two amounts are equal by rule —
 * a leg nobody can know at checkout can be in neither. And only while the
 * back office's ceiling leaves something to pay.
 */
export function pickupLegPaid(pricing: Pick<DeliveryPricing, 'mode' | 'pickupMaxKm'>): boolean {
  return pricing.mode === 'bands' && pricing.pickupMaxKm > 0;
}

/** Everything a delivery is priced on, as the back office set it. */
export interface DeliveryPricing {
  mode: DeliveryFeeMode;
  tiers: DeliveryTier[];
  rates: CourierRates;
  /** The most kilometres of a courier's leg to the shop that are paid (migration 0081). 0: none. */
  pickupMaxKm: number;
}

export interface DeliveryTier {
  /** Upper bound of the band, in kilometres, inclusive. */
  maxKm: number;
  feeCad: number;
}

/**
 * What the shopper pays for delivery, decided by Sougouba rather than by the
 * shop — every courier is Sougouba's, so the shop was never the one to price
 * the run.
 *
 * Bands rather than a per-kilometre rate, the way Uber Eats and DoorDash quote
 * it: a shopper comparing two shops can hold five numbers in their head.
 *
 * The bands are the back office's (`platform_settings.delivery_fee_tiers`,
 * migration 0076). These are the defaults only — the column's own, and what
 * pricing falls back to when the stored value cannot be read.
 */
export const DELIVERY_TIERS: DeliveryTier[] = [
  { maxKm: 2, feeCad: 2.99 },
  { maxKm: 5, feeCad: 3.99 },
  { maxKm: 8, feeCad: 5.49 },
  { maxKm: 12, feeCad: 6.99 },
  { maxKm: Infinity, feeCad: 8.99 },
];

/**
 * The bands as stored — `maxKm: null` for the last, open-ended one — or the
 * defaults when they do not make a usable grid: empty, out of order, a fee that
 * is not a price, or no open-ended band to catch the long runs.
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

/** The bands as JSON carries them: the open-ended one's `Infinity` as null. */
export function deliveryTiersJson(tiers: DeliveryTier[]): { maxKm: number | null; feeCad: number }[] {
  return tiers.map((t) => ({ maxKm: Number.isFinite(t.maxKm) ? t.maxKm : null, feeCad: t.feeCad }));
}

/**
 * A negative or NaN distance is a bug upstream, not a free delivery — it falls
 * into the first band rather than pricing at zero.
 */
export function deliveryFeeFor(km: number, tiers: DeliveryTier[] = DELIVERY_TIERS): number {
  const safe = Number.isFinite(km) ? Math.max(0, km) : 0;
  return (tiers.find((tier) => safe <= tier.maxKm) ?? tiers[tiers.length - 1]).feeCad;
}

/** The stored settings as pricing reads them — `bands` and the defaults for whatever cannot be read. */
export function deliveryPricingOf(row: {
  deliveryFeeMode?: unknown;
  deliveryFeeTiers?: unknown;
  courierBaseFareCad?: unknown;
  courierPerKmCad?: unknown;
  courierPerMinCad?: unknown;
  courierPickupMaxKm?: unknown;
} | null | undefined): DeliveryPricing {
  const maxKm = row?.courierPickupMaxKm === null || row?.courierPickupMaxKm === undefined || row.courierPickupMaxKm === '' ? NaN : Number(row.courierPickupMaxKm);
  return {
    mode: row?.deliveryFeeMode === 'courier_fare' ? 'courier_fare' : 'bands',
    tiers: deliveryTiersOf(row?.deliveryFeeTiers),
    rates: courierRatesOf(row ?? {}),
    pickupMaxKm: Number.isFinite(maxKm) && maxKm >= 0 ? maxKm : MAX_PAID_PICKUP_KM,
  };
}

export const DEFAULT_DELIVERY_PRICING: DeliveryPricing = deliveryPricingOf(null);

/**
 * What the shopper pays for a delivery over this route, and what the courier
 * is paid for it before the tip. Equal, by construction, when the fee is the
 * courier's fare.
 */
export function priceDelivery(
  route: { distanceKm: number; durationMin?: number | null },
  pricing: DeliveryPricing = DEFAULT_DELIVERY_PRICING
): { feeCad: number; courierFareCad: number } {
  const courierFareCad = courierFare(route.distanceKm, route.durationMin ?? 0, pricing.rates);
  return {
    feeCad: pricing.mode === 'courier_fare' ? courierFareCad : deliveryFeeFor(route.distanceKm, pricing.tiers),
    courierFareCad,
  };
}

export function deliveryFeeBetween(from: LatLng, to: LatLng): number {
  return deliveryFeeFor(distanceKm(from, to));
}

// ── points redemption (`data/loyalty.ts`) ───────────────────────────────────

/**
 * Defaults only. Both rates are admin-editable from Phase 4 on
 * (`platform_settings`), so every function below takes them as arguments and
 * these are what an offline preview falls back to — they match the mobile
 * app's own `data/loyalty.ts` constants.
 */
export const POINTS_PER_CAD_REDEEMED = 100;
/** A points discount can cover at most 20 % of the order's subtotal (client brief, août 2026). */
export const MAX_REDEMPTION_SHARE = 0.2;

/** What a stack of points is worth off a receipt. */
export function pointsToDiscountCad(points: number, pointsPerCadRedeemed = POINTS_PER_CAD_REDEEMED): number {
  return roundCad(Math.max(0, points) / pointsPerCadRedeemed);
}

/**
 * The most a shopper can redeem against this order: capped by the share rule,
 * by what they actually have, and rounded down to a whole point.
 *
 * The cap is taken against the **subtotal alone** — never the tax or delivery
 * lines the order also carries. The checkout screen shows a preview of what a
 * shopper *could* spend; this is what actually clears.
 */
export function maxRedeemablePoints(
  subtotalCad: number,
  availablePoints: number,
  rates: { pointsPerCadRedeemed: number; maxRedemptionShare: number } = {
    pointsPerCadRedeemed: POINTS_PER_CAD_REDEEMED,
    maxRedemptionShare: MAX_REDEMPTION_SHARE,
  }
): number {
  const capCad = roundCad(Math.max(0, subtotalCad) * rates.maxRedemptionShare);
  const capPoints = Math.floor(capCad * rates.pointsPerCadRedeemed);
  return Math.max(0, Math.min(capPoints, Math.max(0, availablePoints)));
}

// ── the whole receipt ───────────────────────────────────────────────────────

export interface PricedLine {
  productId: string;
  name: string;
  qty: number;
  unitPriceCad: number;
}

export interface PricedOrder {
  items: PricedLine[];
  subtotalCad: number;
  gstCad: number;
  qstCad: number;
  deliveryFeeCad: number;
  /** The delivery's road kilometres — the straight line only when no route was handed in. */
  distanceKm: number;
  /** Minutes of driving with traffic, when the road route was asked for; null otherwise. */
  durationMin: number | null;
  pointsRedeemed: number;
  pointsDiscountCad: number;
  /** Null when no coupon was applied. The code is echoed back so the receipt can name it. */
  couponCode: string | null;
  couponDiscountCad: number;
  totalCad: number;
}

/** A coupon already looked up and found valid for this order — see `CouponsService`. */
export interface ApplicableCoupon {
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
}

/**
 * What a coupon takes off, against the subtotal.
 *
 * Off the **subtotal only**, like points and for the same reason: discounting
 * the tax lines would mean remitting to Revenu Québec money that was never
 * collected, and discounting delivery would mean the platform paying a courier
 * out of a promotion.
 *
 * ⚠️ `percentage` reads `discountValue` as a **percent** (15 → 15 %), not a
 * rate. This is one of several coupon semantics that are assumed rather than
 * specified — see the warning on `CouponsService`.
 */
export function couponDiscountFor(coupon: ApplicableCoupon | null, subtotalCad: number): number {
  if (!coupon) return 0;
  const base = Math.max(0, subtotalCad);
  const raw =
    coupon.discountType === 'percentage'
      ? base * (Math.min(100, Math.max(0, coupon.discountValue)) / 100)
      : Math.max(0, coupon.discountValue);
  // Never more than the goods are worth: a 20 $ coupon on a 12 $ basket takes
  // 12 $, not 20 $, and certainly does not start eating the delivery fee.
  return roundCad(Math.min(raw, base));
}

/**
 * One order, priced end to end.
 *
 * Every input is something the server looked up for itself — line prices from
 * the catalogue, both coordinates from stored addresses, the points balance
 * from the ledger. Nothing a client sent is trusted as a price, which is the
 * rule the mock's own `createOrder` already followed and the plan restates as
 * "money, identity and delivery proof are never trusted from the client".
 *
 * The total can reach zero (a small order fully covered by points is
 * arithmetically possible only if the 20 % cap were removed, so in practice it
 * cannot) but never goes negative: the discount is bounded by a share of the
 * subtotal, which is itself one of the terms being added.
 */
export function priceOrder(input: {
  items: PricedLine[];
  vendorLocation: LatLng;
  deliveryLocation: LatLng;
  /**
   * The road route from the shop to the shopper (`GeoService.routeBetween`):
   * the fee is drawn on its kilometres. Without it the straight line is used —
   * kept for the tests and the old seed, never what an order is priced on.
   */
  deliveryRoute?: { distanceKm: number; durationMin: number };
  requestedPoints: number;
  availablePoints: number;
  coupon?: ApplicableCoupon | null;
  rates?: { pointsPerCadRedeemed: number; maxRedemptionShare: number };
  /** The back office's bands (`SettingsService.deliveryTiers`); the defaults without them. */
  deliveryTiers?: DeliveryTier[];
  /**
   * A delivery fee decided upstream, which wins over the bands: the courier's
   * fare when the shopper pays that (`priceDelivery`), or the fee already paid
   * for when the order is written after its payment
   * (`PaymentsService.deliveryRouteOf`) — the back office may have changed the
   * prices since.
   */
  deliveryFeeCad?: number;
}): PricedOrder {
  const subtotalCad = roundCad(input.items.reduce((sum, item) => sum + item.unitPriceCad * item.qty, 0));
  const taxes = taxesOn(subtotalCad);

  const km = input.deliveryRoute?.distanceKm ?? distanceKm(input.vendorLocation, input.deliveryLocation);
  const deliveryFeeCad = input.deliveryFeeCad ?? deliveryFeeFor(km, input.deliveryTiers);

  const rates = input.rates ?? { pointsPerCadRedeemed: POINTS_PER_CAD_REDEEMED, maxRedemptionShare: MAX_REDEMPTION_SHARE };

  const pointsRedeemed =
    input.requestedPoints > 0
      ? maxRedeemablePoints(subtotalCad, Math.min(input.requestedPoints, input.availablePoints), rates)
      : 0;
  const pointsDiscountCad = pointsRedeemed > 0 ? pointsToDiscountCad(pointsRedeemed, rates.pointsPerCadRedeemed) : 0;

  const coupon = input.coupon ?? null;
  const couponDiscountCad = couponDiscountFor(coupon, subtotalCad);

  // Both discounts are computed against the **original** subtotal, and their
  // sum is then capped at it. Two rules that need stating because neither is
  // forced by the arithmetic:
  //
  // - Computing the points cap against a coupon-reduced subtotal would mean a
  //   coupon silently shrinking what a shopper's own points are worth, which is
  //   a surprising way to punish using both.
  // - Capping the *sum* is what keeps taxes and delivery payable: without it, a
  //   large coupon plus points could exceed the goods' value and start eating
  //   the tax the platform still has to remit.
  //
  // ⚠️ Whether coupons and points may be combined at all is unspecified (see
  // "Confirm before Phase 0" #6). This allows it; forbidding it later is a
  // one-line change in `CouponsService`, not a repricing.
  const totalDiscountCad = roundCad(Math.min(pointsDiscountCad + couponDiscountCad, subtotalCad));

  return {
    items: input.items,
    subtotalCad,
    gstCad: taxes.gstCad,
    qstCad: taxes.qstCad,
    deliveryFeeCad,
    distanceKm: roundCad(km),
    durationMin: input.deliveryRoute?.durationMin ?? null,
    pointsRedeemed,
    pointsDiscountCad,
    couponCode: coupon?.code ?? null,
    couponDiscountCad,
    totalCad: roundCad(orderTotal(subtotalCad, taxes, deliveryFeeCad) - totalDiscountCad),
  };
}

/**
 * The total in cents, which is the only unit Stripe accepts.
 *
 * `Math.round` rather than a truncation: `19.99 * 100` is `1998.9999999999998`
 * in IEEE 754, and `Math.trunc` would charge 19,98 $ for a 19,99 $ order — a
 * one-cent shortfall on roughly half of all totals, and a receipt that does not
 * match the charge.
 */
export function toStripeAmount(totalCad: number): number {
  return Math.round(totalCad * 100);
}
