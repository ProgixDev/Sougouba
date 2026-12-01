import type { Db } from '../db/client.js';
import { completeThread, loadDisputeThreads, type DisputeMessageView } from './dispute-thread.js';
import { camelize } from '../db/case.js';
import { unwrap } from '../db/unwrap.js';
import { roundCad } from './pricing.js';
import { loadShopIssueThreads, shopIssueThread, type ShopIssueEnds } from './shop-issue-thread.js';
import { refundShareOf, splitOrder } from './split.js';

/**
 * The one shape an order leaves this API in — the app's `Order` type
 * (`data/types.ts` in the mobile repo), whichever party is asking.
 *
 * Before this existed each endpoint answered with its own slice: the shopper and
 * the merchant got the flat `orders` row (`deliveryAddressStreet`, …) with no
 * delivery; the courier got a hand-picked join keyed `orderId`. The app reads
 * `order.deliveryAddress.label`, `order.delivery.earningsCad`, `order.id` — so
 * opening an order crashed the shopper's app, and a courier's earnings summed
 * to zero because no run carried a `delivery`.
 *
 * Additive on purpose: every flat column is still there, so a client written
 * against the old rows (the admin back office) keeps working.
 *
 * `revealPin` is only ever true for the **shopper**. The PIN is what they read
 * aloud at the door; it proves the handover only while the courier cannot learn
 * it any other way. A merchant has no use for it, and a courier who could read
 * it from here could close a run without meeting anyone.
 *
 * `courierCard` attaches who is carrying the order — name, photo, phone,
 * vehicle — for the shopper and the shop. There is no other way for them to
 * learn it: `/couriers/me` is the courier's own file, and a roster endpoint
 * would be a directory of people's phone numbers. Before this, the tracking
 * card asked `/couriers/me`, got a 404, and never appeared.
 */
export type OrderView = Record<string, unknown> & { id: string };

/**
 * What the shop is owed for one order and how it is reached — the payouts' own
 * rule (`split.ts`), with the commission fixed when the order was placed. The
 * shop's apps show it as is rather than working it out again, so the figure on
 * an order is the one its payout adds.
 */
export interface ShopShare {
  /** The commission rate the order was placed at (0.12), when it was recorded. */
  commissionRate: number | null;
  commissionCad: number;
  /** The shop's own promo code — it funds it. */
  couponCad: number;
  /** TPS and TVQ on the goods: paid to the shop, which remits them. */
  taxesCad: number;
  /** The shop's part of a refund given after delivery, taken back from its payouts. */
  refundWithheldCad: number;
  /**
   * What the shop is owed: 0 on a cancelled order, which pays nothing —
   * unless its sale was kept (`saleKept`), and then its whole share.
   */
  shareCad: number;
  /**
   * The order was cancelled after the courier left with it, and the shop
   * keeps the sale: paid as a delivered order is (migration 0087).
   */
  saleKept: boolean;
}

/**
 * Which of these cancelled orders left the shop its sale. A database older
 * than 0087 has no such column: nothing was kept there.
 */
async function salesKeptAmong(db: Db, orderIds: string[]): Promise<Set<string>> {
  if (orderIds.length === 0) return new Set();
  const { data, error } = await db.from('order_settlements').select('order_id').in('order_id', orderIds).not('sale_kept_at', 'is', null);
  if (error) return new Set();
  return new Set((data ?? []).map((row) => row.order_id));
}

function shopShareOf(row: Record<string, unknown>, saleKept = false): ShopShare | null {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const recorded = num(row.commissionCad);
  const rate = num(row.commissionRate);
  // An order from before commissions were recorded: no figure rather than a guess.
  if (recorded === null && rate === null) return null;
  const money = {
    subtotalCad: Number(row.subtotalCad),
    gstCad: Number(row.gstCad),
    qstCad: Number(row.qstCad),
    deliveryFeeCad: Number(row.deliveryFeeCad),
    totalCad: Number(row.totalCad),
    couponDiscountCad: num(row.couponDiscountCad),
  };
  const split = splitOrder(money, recorded !== null ? { commissionCad: recorded } : { rate: rate! });
  const refundWithheldCad =
    row.status === 'delivered' && row.refundedAt
      ? refundShareOf({ totalCad: money.totalCad, merchantShareCad: split.merchantShareCad }, num(row.refundAmountCad) ?? 0)
      : 0;
  return {
    commissionRate: rate,
    commissionCad: split.commissionCad,
    couponCad: money.couponDiscountCad ?? 0,
    taxesCad: roundCad(money.gstCad + money.qstCad),
    refundWithheldCad,
    shareCad: row.status === 'cancelled' && !saleKept ? 0 : roundCad(split.merchantShareCad - refundWithheldCad),
    saleKept,
  };
}

/**
 * Whose eyes a review is being shown to. The shopper wrote it and sees all of
 * it; the shop sees its own mark and the comment, never what was said about the
 * courier. Left out (the courier's reads, the admin's), no review is attached.
 */
export type ReviewAudience = 'customer' | 'merchant';

type ReviewRow = {
  orderId: string;
  vendorRating: number;
  courierRating: number | null;
  comment: string | null;
  createdAt: string;
  commentHiddenAt: string | null;
  removedAt: string | null;
};

/** PostgREST's and Postgres's "no such table" — see `reviewsFor`. */
const MISSING_TABLE = new Set(['PGRST205', '42P01']);
let warnedMissingReviews = false;

/**
 * The reviews on these orders.
 *
 * ⚠️ Unlike every other read here, a missing table is tolerated: it answers "no
 * reviews" instead of failing. This sits on the path of *every* order read, and
 * the code can reach a database before `0036_order_reviews.sql` does — at which
 * point a strict read would take down order history, tracking and the shop's
 * queue to protect a feature nobody can use yet. Any other error still throws.
 * Delete the tolerance once the migration is applied everywhere.
 */
async function reviewsFor(db: Db, orderIds: string[]): Promise<ReviewRow[]> {
  const { data, error } = await db
    .from('order_reviews')
    .select(
      'orderId:order_id, vendorRating:vendor_rating, courierRating:courier_rating, comment, createdAt:created_at, commentHiddenAt:comment_hidden_at, removedAt:removed_at'
    )
    .in('order_id', orderIds);
  if (error) {
    if (MISSING_TABLE.has(error.code)) {
      if (!warnedMissingReviews) {
        warnedMissingReviews = true;
        console.warn('[reviews] order_reviews does not exist yet — apply drizzle/0036_order_reviews.sql');
      }
      return [];
    }
    return unwrap<ReviewRow[]>(Promise.resolve({ data: null, error }));
  }
  return data ?? [];
}

/** A `disputes` row as it is read here — the columns the thread fallback and the money need. */
type DisputeColumns = {
  orderId: string;
  message: string;
  openedAt: string;
  merchantReply?: string | null;
  answeredAt?: string | null;
  refundAmountCad?: string | number | null;
};

type Parts = {
  items: unknown[];
  statusHistory: { status: string; at: string }[];
  dispute: unknown;
  delivery: Record<string, unknown> | null;
  courierIssue: unknown;
  shopIssue: unknown;
  review: unknown;
};

let warnedMissingShopIssues = false;

/**
 * The problems shops reported on these orders (`vendor_issues`, 0068).
 *
 * A missing table is tolerated, for the reason `reviewsFor` gives: this sits on
 * the path of the shop's whole order queue, and the code can reach a database
 * before the migration does. Any other error still throws.
 */
async function shopIssuesFor(db: Db, orderIds: string[]): Promise<Record<string, unknown>[]> {
  const { data, error } = await db
    .from('vendor_issues')
    .select('order_id, reason, message, at, status, resolution, resolved_at, awaiting_shop, attachments')
    .in('order_id', orderIds);
  if (error) {
    if (MISSING_TABLE.has(error.code)) {
      if (!warnedMissingShopIssues) {
        warnedMissingShopIssues = true;
        console.warn('[shop issues] vendor_issues does not exist yet — apply drizzle/0068_vendor_issues.sql');
      }
      return [];
    }
    return unwrap<Record<string, unknown>[]>(Promise.resolve({ data: null, error }));
  }
  return data ?? [];
}

export async function hydrateOrders(
  db: Db,
  rawRows: Record<string, unknown>[],
  opts: {
    revealPin: boolean;
    courierCard: boolean;
    review?: ReviewAudience;
    /**
     * The building's door code. Defaults to `revealPin`: the shopper typed it.
     * The courier carrying the run gets it too (`DeliveryService.run`); the
     * shop never does — it has no reason to know how to get into someone's
     * building.
     */
    revealDoorCode?: boolean;
    /**
     * The dispute's thread — every message, each photo with a signed link. For
     * the two sides of the order, when they open it; not on lists.
     */
    disputeThread?: boolean;
    /**
     * The problem the shop reported on the order, if any. For the shop alone:
     * it is addressed to the platform, and may be about the shopper or the
     * courier reading the same order.
     */
    shopIssue?: boolean;
    /** What the shop is owed for each order (`ShopShare`). For the shop alone. */
    shopShare?: boolean;
    /**
     * On an order handed over after a breakdown (migration 0088): who has the
     * goods, with their phone. For the courier coming to collect them alone.
     */
    handoverContact?: boolean;
  }
): Promise<OrderView[]> {
  if (rawRows.length === 0) return [];
  const rows = camelize<(Record<string, unknown> & { id: string })[]>(rawRows);
  const ids = rows.map((r) => r.id);

  const vendorIds = [...new Set(rows.map((r) => r.vendorId as string))];
  const [items, history, disputes, deliveries, issues, reviews, vendors, shopIssues, threads] = await Promise.all([
    unwrap<{ orderId: string; productId: string; name: string; qty: number; unitPriceCad: string }[]>(
      db
        .from('order_items')
        .select('orderId:order_id, productId:product_id, name, qty, unitPriceCad:unit_price_cad')
        .in('order_id', ids)
    ),
    unwrap<{ orderId: string; status: string; at: string }[]>(
      db.from('order_status_history').select('orderId:order_id, status, at').in('order_id', ids)
    ),
    unwrap<Record<string, unknown>[]>(db.from('disputes').select('*').in('order_id', ids)),
    unwrap<Record<string, unknown>[]>(
      db
        .from('order_deliveries')
        .select(
          'order_id, courier_id, accepted_at, picked_up_at, delivered_at, pickup_eta_min, dropoff_eta_min, distance_km, pin, tip_cad, earnings_cad, pickup_distance_km, pickup_pay_cad, pickup_paid_km, customer_reported_at, handover_requested_at, handover_reason'
        )
        .in('order_id', ids)
    ),
    unwrap<Record<string, unknown>[]>(
      db.from('courier_issues').select('order_id, reason, message, at, status').in('order_id', ids)
    ),
    opts.review ? reviewsFor(db, ids) : Promise.resolve([] as ReviewRow[]),
    // The shop's name on each order, so a list never has to fetch every shop
    // to label its rows (the customer's tab used to load 100 shops for this).
    unwrap<{ id: string; name: string }[]>(db.from('vendors').select('id, name').in('id', vendorIds)),
    opts.shopIssue ? shopIssuesFor(db, ids) : Promise.resolve([] as Record<string, unknown>[]),
    opts.disputeThread ? loadDisputeThreads(db, ids) : Promise.resolve(new Map<string, DisputeMessageView[]>()),
  ]);
  const vendorNameById = new Map(vendors.map((v) => [v.id, v.name]));
  // Who holds each handed-over order — read only for the courier collecting it.
  const holderIds = opts.handoverContact
    ? [...new Set(rows.filter((r) => r.handoverAt && r.handoverCourierId).map((r) => r.handoverCourierId as string))]
    : [];
  const holders = new Map<string, { fullName: string; phone: string | null }>();
  if (holderIds.length > 0) {
    const { data } = await db.from('couriers').select('id, fullName:full_name, phone').in('id', holderIds);
    for (const holder of (data ?? []) as { id: string; fullName: string; phone: string | null }[]) {
      holders.set(holder.id, { fullName: holder.fullName, phone: holder.phone ?? null });
    }
  }
  // Read only for the shop, and only when something on the page was cancelled.
  const keptSales = opts.shopShare
    ? await salesKeptAmong(db, rows.filter((r) => r.status === 'cancelled').map((r) => r.id))
    : new Set<string>();

  const courierIds = [...new Set(deliveries.map((d) => d.courier_id as string))];
  const cards =
    opts.courierCard && courierIds.length > 0
      ? await unwrap<Record<string, unknown>[]>(
          db
            .from('couriers')
            .select('id, full_name, photo_url, phone, vehicle, plate, rating, delivery_count')
            .in('id', courierIds)
        )
      : [];
  const cardById = new Map(
    camelize<Record<string, any>[]>(cards).map((c) => [c.id as string, { ...c, rating: Number(c.rating) }])
  );

  // The conversations on the shops' reports (0082), photos signed (0083) — read only for the orders that have one.
  const reports = camelize<(ShopIssueEnds & { orderId: string } & Record<string, any>)[]>(shopIssues);
  const shopThreads = await loadShopIssueThreads(db, reports);

  const parts = new Map<string, Parts>();
  for (const id of ids) {
    parts.set(id, { items: [], statusHistory: [], dispute: null, delivery: null, courierIssue: null, shopIssue: null, review: null });
  }
  for (const item of items) {
    parts.get(item.orderId)!.items.push({
      productId: item.productId,
      name: item.name,
      qty: item.qty,
      unitPriceCad: Number(item.unitPriceCad),
    });
  }
  for (const event of history) {
    parts.get(event.orderId)!.statusHistory.push({ status: event.status, at: event.at });
  }
  for (const dispute of camelize<DisputeColumns[]>(disputes)) {
    parts.get(dispute.orderId)!.dispute = {
      ...dispute,
      // `numeric` reaches JSON as a string through PostgREST.
      ...(dispute.refundAmountCad == null ? {} : { refundAmountCad: Number(dispute.refundAmountCad) }),
      // Rows when there are some; the dispute's own columns on a database the
      // thread's migration has not reached.
      ...(opts.disputeThread ? { messages: completeThread(threads.get(dispute.orderId), dispute) } : {}),
    };
  }
  for (const d of camelize<Record<string, any>[]>(deliveries)) {
    const { orderId, pin, ...rest } = d;
    parts.get(orderId)!.delivery = {
      ...rest,
      // `numeric` columns reach JSON as strings through PostgREST.
      distanceKm: Number(rest.distanceKm),
      tipCad: Number(rest.tipCad),
      earningsCad: Number(rest.earningsCad),
      // The leg to the shop: its road kilometres, and what it paid — 0 when it is not paid (migration 0080).
      pickupDistanceKm: rest.pickupDistanceKm == null ? null : Number(rest.pickupDistanceKm),
      pickupPayCad: Number(rest.pickupPayCad ?? 0),
      // How many of those kilometres were paid, under the ceiling of the day (migration 0081).
      pickupPaidKm: Number(rest.pickupPaidKm ?? 0),
      ...(opts.revealPin ? { pin } : {}),
      ...(cardById.has(rest.courierId) ? { courier: cardById.get(rest.courierId) } : {}),
    };
  }
  for (const issue of camelize<{ orderId: string }[]>(issues)) {
    const { orderId, ...rest } = issue;
    parts.get(orderId)!.courierIssue = rest;
  }
  for (const issue of reports) {
    // The report's own photos are in the first line of the thread, signed: the bare paths are nobody's to read.
    const { orderId, awaitingShop, attachments: _paths, ...rest } = issue;
    parts.get(orderId)!.shopIssue = {
      ...rest,
      // Whose turn it is on an open report, and the whole conversation: the
      // first words, what followed, the closing answer. `message` and
      // `resolution` stay beside them for an app from before the conversation.
      awaitingShop: Boolean(awaitingShop),
      messages: shopThreads.get(orderId) ?? shopIssueThread(issue),
    };
  }
  for (const review of reviews) {
    const { orderId, courierRating, commentHiddenAt, removedAt, ...rest } = review;
    if (opts.review === 'customer') {
      // The customer keeps seeing what they wrote — moderation is about what
      // others read, not about rewriting their own record.
      parts.get(orderId)!.review = { ...rest, courierRating };
      continue;
    }
    // The merchant: a review the back office removed is not shown at all, and
    // a hidden comment leaves only the stars.
    if (removedAt) continue;
    parts.get(orderId)!.review = commentHiddenAt ? { ...rest, comment: null } : rest;
  }
  // Oldest first, so the timeline reads top to bottom. `at` is an ISO string —
  // PostgREST never hands back a Date.
  for (const p of parts.values()) p.statusHistory.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const revealDoorCode = opts.revealDoorCode ?? opts.revealPin;

  return rows.map((rawRow) => {
    // Out of the flat spread below, or the shop would read it off the row.
    // The cancellation columns leave it too and come back as `cancellation`,
    // minus what is not for these readers.
    const {
      deliveryDoorCode,
      cancelledAt,
      cancelledBy,
      cancelledById: _actor,
      cancelReason,
      cancelNote,
      // The two timers' bookkeeping: of no use to anyone reading an order.
      noCourierAlertedAt: _alerted,
      shopRemindedAt: _reminded,
      // The hand-over's columns leave the row and come back as `handover`.
      handoverAt,
      handoverCourierId,
      handoverLat,
      handoverLng,
      handoverDistanceKm: _handoverKm,
      handoverDurationMin: _handoverMin,
      ...row
    } = rawRow;
    const p = parts.get(row.id)!;
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return {
      ...row,
      deliveryInstructions: {
        unit: row.deliveryUnit ?? null,
        notes: row.deliveryNotes ?? null,
        dropoff: row.deliveryDropoff ?? 'hand',
        ...(revealDoorCode ? { doorCode: deliveryDoorCode ?? null } : {}),
      },
      subtotalCad: Number(row.subtotalCad),
      gstCad: Number(row.gstCad),
      qstCad: Number(row.qstCad),
      deliveryFeeCad: Number(row.deliveryFeeCad),
      totalCad: Number(row.totalCad),
      vendorName: vendorNameById.get(row.vendorId as string) ?? null,
      pointsDiscountCad: num(row.pointsDiscountCad),
      couponDiscountCad: num(row.couponDiscountCad),
      deliveryAddress: {
        label: row.deliveryAddressLabel,
        street: row.deliveryAddressStreet,
        city: row.deliveryAddressCity,
        postalCode: row.deliveryAddressPostalCode,
        lat: num(row.deliveryAddressLat),
        lng: num(row.deliveryAddressLng),
      },
      items: p.items,
      statusHistory: p.statusHistory,
      dispute: p.dispute,
      delivery: p.delivery,
      courierIssue: p.courierIssue,
      // Present only on the shop's reads; absent — not null — on everyone else's.
      ...(opts.shopIssue ? { shopIssue: p.shopIssue } : {}),
      ...(opts.shopShare ? { shopShare: shopShareOf(row, keptSales.has(row.id)) } : {}),
      review: p.review,
      // The order's courier broke down and another was sent (migration 0088):
      // where the goods were handed over, and — `pending` — whether they still
      // wait there. Null on every other order.
      handover: handoverAt
        ? {
            at: handoverAt as string,
            lat: num(handoverLat),
            lng: num(handoverLng),
            pending: row.status === 'ready',
            ...(opts.handoverContact && holders.has(handoverCourierId as string) ? { from: holders.get(handoverCourierId as string) } : {}),
          }
        : null,
      // Who ended the order and why, for whoever is looking at it — shopper,
      // shop or courier. The reason staff wrote stays in the back office: it is
      // addressed to colleagues ("suspected fraud"), not to the people it is
      // about. `by` is null on an order cancelled before this was recorded.
      cancellation:
        row.status === 'cancelled'
          ? {
              by: cancelledBy ?? null,
              reason: cancelReason ?? null,
              note: cancelledBy === 'admin' ? null : (cancelNote ?? null),
              at: cancelledAt ?? null,
            }
          : null,
      // Null until money has gone back. Present on a cancelled order once
      // Stripe confirmed the refund — which is what lets the app say
      // "remboursée" rather than promise it.
      refund: row.refundedAt ? { amountCad: num(row.refundAmountCad), at: row.refundedAt } : null,
    };
  });
}
