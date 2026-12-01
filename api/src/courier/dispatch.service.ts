import {
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { PostgrestError } from '@supabase/supabase-js';

import type { Db } from '../db/client.js';
import { camelize } from '../db/case.js';
import { DB } from '../db/db.module.js';
import { one } from '../db/embed.js';
import { unwrap, unwrapRpc } from '../db/unwrap.js';
import { courierFare, generateDeliveryPin, legDurationMin, legMinutes, paidPickupKm, pickupLegPay, type VehicleType } from './courier-pay.js';
import { SettingsService } from '../loyalty/settings.service.js';
import { pickupLegPaid } from '../orders/pricing.js';
import { HEARTBEAT_TTL_MS, MAX_PICKUP_DISTANCE_KM, offerExpiryFrom, ROAD_RANKED_CANDIDATES } from './dispatch-rules.js';
import { GeoService } from '../geo/geo.service.js';
import { ROAD_FACTOR } from '../geo/route.js';
import { NotifyService } from '../notifications/notify.service.js';
import { type Bilingual, both } from '../common/i18n/bilingual.js';

/** A courier `dispatch_next_courier` proposes: who, on what, how far from the shop, and from where. */
interface Candidate {
  id: string;
  vehicle: string;
  /** The straight line as the database gives it; the road once `nearestByRoad` has been through. */
  distance_to_pickup_km: number;
  /** Their last position. Absent from a database migration 0079 has not reached. */
  lat?: number | null;
  lng?: number | null;
  /** Mapbox's driving minutes to the shop. Absent when it did not answer. */
  road_min?: number | null;
}

/**
 * The SQL half of the great-circle distance now lives in
 * `dispatch_next_courier` (migration `rpc_dispatch_scheduler`), because the
 * ranking has to happen in the database: ranking in Node would mean pulling
 * every online courier into memory on every tick to sort them — a full scan of
 * the roster every few seconds to pick one row — and ranking *after* a LIMIT
 * would rank the wrong candidates entirely.
 *
 * `haversine` below is still the TypeScript twin, for values already in memory.
 */
@Injectable()
export class DispatchService {
  private readonly logger = new Logger(DispatchService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notify: NotifyService,
    private readonly settings: SettingsService,
    private readonly geo: GeoService
  ) {}

  /**
   * One tick: lapse what has run out, then offer what is waiting.
   *
   * Expiry runs first so a courier who just let an offer lapse is excluded from
   * this tick's ranking rather than being re-offered the same run instantly.
   */
  async tick(): Promise<{ expired: number; offered: number }> {
    const expired = await this.expireLapsedOffers();
    const offered = await this.offerWaitingOrders();
    return { expired, offered };
  }

  /**
   * Mark every pending offer past its deadline as `expired`.
   *
   * This is the rule the mock could not enforce: its timeout lived in a
   * `setTimeout` on the courier's device, so an offer on a killed app simply
   * stayed pending forever and the order stalled.
   */
  private async expireLapsedOffers(): Promise<number> {
    // `expires_at <= now()` is evaluated by the database, not by a clock this
    // process holds — a scheduler whose host drifts would otherwise expire
    // offers early or late.
    const count = await unwrapRpc<number>(this.db.rpc('dispatch_expire_lapsed'));
    if (count > 0) this.logger.log(`Expired ${count} dispatch offer(s)`);
    return count;
  }

  /**
   * Offer every order that is packed and has nobody carrying it.
   *
   * "Waiting" is `ready` with no `order_deliveries` row and no *live* offer
   * outstanding. An order still `preparing` is deliberately not offerable — a
   * courier who arrives before the food does is a courier standing in a
   * kitchen.
   */
  private async offerWaitingOrders(): Promise<number> {
    const rows = await unwrap<
      {
        order_id: string;
        vendor_id: string;
        pickup_lat: number;
        pickup_lng: number;
        dropoff_lat: number;
        dropoff_lng: number;
      }[]
    >(this.db.rpc('dispatch_waiting_orders', { p_limit: 50 }));

    const waiting = rows.map((r) => ({
      orderId: r.order_id,
      vendorId: r.vendor_id,
      pickupLat: r.pickup_lat,
      pickupLng: r.pickup_lng,
      dropoffLat: r.dropoff_lat,
      dropoffLng: r.dropoff_lng,
    }));

    let offered = 0;
    for (const order of waiting) {
      if (await this.offerNextCourier(order)) offered++;
    }
    return offered;
  }

  /**
   * Hand one order to the nearest eligible courier who has not already seen it.
   *
   * Eligible is: approved, on shift, recently heard from, not already carrying
   * something, and within `MAX_PICKUP_DISTANCE_KM` of the shop. Ranked by
   * distance from the **shop**, not the shopper — the first thing that has to
   * happen is someone reaching the counter — and by the **road**, not the
   * straight line: across a river, the nearest as the crow flies is the
   * farthest to drive (`nearestByRoad`).
   */
  private async offerNextCourier(order: {
    orderId: string;
    vendorId: string;
    pickupLat: number;
    pickupLng: number;
    dropoffLat: number;
    dropoffLng: number;
  }): Promise<boolean> {
    const staleBefore = new Date(Date.now() - HEARTBEAT_TTL_MS);

    // Four `not exists` correlations plus a distance used in the WHERE, the
    // ORDER BY and the projection — see `dispatch_next_courier`. It answers
    // with the nearest few by the straight line, nearest first.
    const candidates = await unwrap<Candidate[]>(
      this.db.rpc('dispatch_next_courier', {
        p_order_id: order.orderId,
        p_pickup_lat: order.pickupLat,
        p_pickup_lng: order.pickupLng,
        p_stale_before: staleBefore.toISOString(),
        p_max_pickup_km: MAX_PICKUP_DISTANCE_KM,
        p_limit: ROAD_RANKED_CANDIDATES,
      })
    );
    const candidate = await this.nearestByRoad(candidates ?? [], { lat: order.pickupLat, lng: order.pickupLng });

    if (!candidate) {
      // Not an error: every nearby courier may have passed, or none may be on
      // shift. The order waits for the next tick. Phase 10's alerting is where
      // "waiting too long" becomes someone's problem.
      return false;
    }

    // The road route the order was priced on: from the shop on, the courier is
    // offered — and so paid — on the kilometres the shopper paid for. The
    // straight line only for an order placed before routes were recorded.
    const route = await this.orderRoute(order.orderId);
    const vehicle = candidate.vehicle as VehicleType;
    const toDropoff = route.km ?? haversine(order.pickupLat, order.pickupLng, order.dropoffLat, order.dropoffLng);
    const pricing = await this.settings.deliveryPricing();
    // The fare kept on the order when it was placed; today's rates for an order without one.
    const fareCad = route.fareCad ?? courierFare(toDropoff, legMinutes(toDropoff, vehicle, route.min), pricing.rates);

    // The leg to the shop, paid on top while the fee is by bands
    // (`pickupLegPaid`): on the kilometres the offer states, rounded as they
    // are stored, so the distance a courier reads is the one they are paid —
    // up to the back office's ceiling, where a long leg stops (migration 0081).
    const toPickup = round2(Number(candidate.distance_to_pickup_km));
    const legPaid = pickupLegPaid(pricing);
    const pickupPaidKm = legPaid ? paidPickupKm(toPickup, pricing.pickupMaxKm) : 0;
    const pickupPayCad = legPaid
      ? pickupLegPay(toPickup, legMinutes(toPickup, vehicle, candidate.road_min), pricing.rates, pricing.pickupMaxKm)
      : 0;
    const earningsCad = round2(fareCad + pickupPayCad);

    // The offer is made by the database, with the order's row locked: the list
    // this tick works from is a moment old, and an order cancelled in that
    // moment must not be offered (`dispatch_offer`, migration 0072). It answers
    // with no id when it made no offer — the order is no longer waiting, or a
    // racing tick already offered this pair.
    const offerId = await unwrapRpc<string | null>(
      this.db.rpc('dispatch_offer', {
        p_order_id: order.orderId,
        p_courier_id: candidate.id,
        p_vendor_id: order.vendorId,
        p_expires_at: offerExpiryFrom().toISOString(),
        p_distance_to_pickup_km: toPickup,
        p_distance_to_dropoff_km: round2(toDropoff),
        // The tip is unknown at offer time and is not promised here. Quoting a
        // number that later shrinks is worse than quoting the floor.
        p_estimated_earnings_cad: earningsCad,
        // Kept on the offer, then on the delivery when it is accepted: the run
        // pays the leg as it was offered (migration 0080).
        p_pickup_pay_cad: pickupPayCad,
        // How many of the leg's kilometres that covers: the ceiling can move,
        // so the figure is kept with the run rather than worked out later.
        p_pickup_paid_km: pickupPaidKm,
      })
    );
    if (!offerId) return false;

    // Only for an offer this tick actually created — nobody is told about a
    // run they were not offered.
    await this.notify.offerMade({
      courierId: candidate.id,
      vendorId: order.vendorId,
      distanceToPickupKm: toPickup,
      earningsCad,
    });

    return true;
  }

  /**
   * Of the few couriers nearest the shop as the crow flies, the one nearest by
   * the road — with that road distance as their distance to the pickup, which
   * is what the offer states, the pickup time is worked out on, and the leg
   * to the shop is paid on.
   *
   * The straight line's own nearest when Mapbox does not answer or a candidate
   * comes without a position (a database migration 0079 has not reached): an
   * order is never left waiting for a map. Their distance is then the straight
   * line lengthened to what the road usually is — the order's own fallback
   * (`estimatedRoute`) — so a courier is not paid a shorter leg for an outage.
   * A courier no road joins to the shop goes after those one does.
   */
  private async nearestByRoad(candidates: Candidate[], pickup: { lat: number; lng: number }): Promise<Candidate | null> {
    if (candidates.length === 0) return null;
    const located = candidates.every((c) => c.lat != null && c.lng != null);
    const legs = located
      ? await this.geo.roadLegsTo(pickup, candidates.map((c) => ({ lat: Number(c.lat), lng: Number(c.lng) })))
      : null;
    if (!legs || legs.every((leg) => leg === null)) {
      const nearest = candidates[0];
      return { ...nearest, distance_to_pickup_km: Number(nearest.distance_to_pickup_km) * ROAD_FACTOR };
    }

    let best: Candidate | null = null;
    for (const [i, candidate] of candidates.entries()) {
      const leg = legs[i];
      if (!leg) continue;
      // Strictly nearer only: on a tie the straight line's order stands.
      if (!best || leg.distanceKm < Number(best.distance_to_pickup_km)) {
        best = { ...candidate, distance_to_pickup_km: leg.distanceKm, road_min: leg.durationMin };
      }
    }
    return best;
  }

  /**
   * The road kilometres and driving minutes recorded on the order
   * (`OrdersService.recordRoute`); nulls before that existed. Never throws: an
   * order without its route — or a database without the columns yet, between
   * a deploy and migration 0073 — is offered on the straight line rather than
   * not offered at all.
   */
  private async orderRoute(
    orderId: string
  ): Promise<{ km: number | null; min: number | null; fareCad: number | null; handoverFrom: string | null }> {
    const { data, error } = await this.db
      .from('orders')
      .select(
        `km:delivery_distance_km, min:delivery_duration_min, fare:courier_fare_cad,
         handoverAt:handover_at, handoverKm:handover_distance_km, handoverMin:handover_duration_min, handoverFrom:handover_courier_id`
      )
      .eq('id', orderId)
      .maybeSingle();
    if (error || !data) return { km: null, min: null, fareCad: null, handoverFrom: null };
    const row = data as {
      km: number | string | null;
      min: number | null;
      fare: number | string | null;
      handoverAt?: string | null;
      handoverKm?: number | string | null;
      handoverMin?: number | null;
      handoverFrom?: string | null;
    };
    // Handed over after a breakdown (migration 0088): what is left to ride is
    // the road from where the goods are, not the order's — and it is paid at
    // today's rates on those kilometres, the order's fare being the whole trip's.
    if (row.handoverAt) {
      return {
        km: row.handoverKm == null ? null : Number(row.handoverKm),
        min: row.handoverMin ?? null,
        fareCad: null,
        handoverFrom: row.handoverFrom ?? null,
      };
    }
    return { km: row.km == null ? null : Number(row.km), min: row.min ?? null, fareCad: row.fare == null ? null : Number(row.fare), handoverFrom: null };
  }

  /**
   * The run's fare, from the shop to the shopper — before the tip, and before
   * the leg to the shop where that is paid: the fare kept on the order when it
   * was placed — the amount the shopper paid, when the fee is the courier's
   * fare — or, for an order without one, today's rates on its kilometres and
   * minutes.
   */
  private async fareFor(orderFareCad: number | null, km: number, minutes: number): Promise<number> {
    if (orderFareCad != null) return orderFareCad;
    return courierFare(km, minutes, (await this.settings.deliveryPricing()).rates);
  }

  /** A courier's own live offer, if they have one. */
  async pendingOffersFor(courierId: string) {
    const rows = await unwrap<any[]>(
      this.db
        .from('dispatch_offers')
        .select(
          `id, orderId:order_id, vendorId:vendor_id, offeredAt:offered_at, expiresAt:expires_at,
           distanceToPickupKm:distance_to_pickup_km, distanceToDropoffKm:distance_to_dropoff_km,
           estimatedEarningsCad:estimated_earnings_cad,
           vendors!inner(vendorName:name),
           orders!inner(deliveryAddressStreet:delivery_address_street,
                        deliveryAddressCity:delivery_address_city,
                        handoverAt:handover_at)`
        )
        .eq('courier_id', courierId)
        .is('outcome', null)
        // Compared against the database's clock, not this process's.
        .gt('expires_at', new Date().toISOString())
        .order('expires_at', { ascending: true })
    );

    return rows.map((r) => {
      const vendor = one<any>(r.vendors);
      const order = one<any>(r.orders);
      return {
        id: r.id,
        orderId: r.orderId,
        vendorId: r.vendorId,
        vendorName: vendor?.vendorName,
        offeredAt: r.offeredAt,
        expiresAt: r.expiresAt,
        distanceToPickupKm: Number(r.distanceToPickupKm),
        distanceToDropoffKm: Number(r.distanceToDropoffKm),
        estimatedEarningsCad: Number(r.estimatedEarningsCad),
        deliveryAddressStreet: order?.deliveryAddressStreet,
        deliveryAddressCity: order?.deliveryAddressCity,
        // The order is collected from a courier who broke down, not at the shop (migration 0088).
        handover: Boolean(order?.handoverAt),
      };
    });
  }

  /**
   * A courier takes the run.
   *
   * Two couriers can tap Accepter within the same second, and the loser has to
   * be told rather than silently handed a delivery someone else is already
   * driving. The compare-and-swap is the `order_deliveries` insert: its primary
   * key is `order_id`, so the second one violates it and loses. That is the
   * same rule the mock's `assignCourier` stated ("refuses an order that already
   * has a courier") but could only enforce because it was single-threaded.
   *
   * Note this does **not** advance the order status: picking the food up is a
   * separate act, and `ready` is still the truth until it happens.
   */
  async accept(courierId: string, offerId: string) {
    const offer = await unwrap<{
      id: string;
      orderId: string;
      expiresAt: string;
      outcome: string | null;
      distanceToPickupKm: string;
      distanceToDropoffKm: string;
      pickupPayCad: string | number | null;
    } | null>(
      this.db
        .from('dispatch_offers')
        .select(
          `id, orderId:order_id, expiresAt:expires_at, outcome,
           distanceToPickupKm:distance_to_pickup_km, distanceToDropoffKm:distance_to_dropoff_km,
           pickupPayCad:pickup_pay_cad`
        )
        .eq('id', offerId)
        .eq('courier_id', courierId)
        .maybeSingle()
    );
    if (!offer) throw new NotFoundException(both('Offre introuvable', 'Offer not found'));
    if (offer.outcome) throw new ConflictException(ALREADY_ANSWERED[offer.outcome] ?? ALREADY_ANSWERED.expired);
    // ⚠️ `expiresAt` is an ISO string here, not a Date — PostgREST returns
    // JSON. `offer.expiresAt <= new Date()` would compare a string to a Date
    // and silently coerce.
    if (Date.parse(offer.expiresAt) <= Date.now()) throw new ConflictException(both('Cette offre a expiré', 'This offer has expired'));

    const courier = await unwrap<{ vehicle: string; fullName: string }>(
      this.db.from('couriers').select('vehicle, fullName:full_name').eq('id', courierId).single()
    );

    const toPickup = Number(offer.distanceToPickupKm);
    // The offer's: the order's road kilometres since routes were recorded.
    const toDropoff = Number(offer.distanceToDropoffKm);
    const route = await this.orderRoute(offer.orderId);
    const minutes = legMinutes(toDropoff, courier.vehicle as VehicleType, route.min);

    // The claim is the insert: `order_deliveries.order_id` is unique, so the
    // second courier to tap Accepter inserts nothing and is told, rather than
    // both being handed the same run. That is the rule the mock's
    // `assignCourier` stated but could only enforce because it was
    // single-threaded. See `dispatch_accept`.
    const orderId = await unwrapRpc<string>(
      this.db.rpc('dispatch_accept', {
        p_offer_id: offerId,
        p_order_id: offer.orderId,
        p_courier_id: courierId,
        p_pickup_eta_min: legDurationMin(toPickup, courier.vehicle as VehicleType),
        p_dropoff_eta_min: minutes,
        p_distance_km: round2(toDropoff),
        // A real secret, generated once and stored — never derived from the
        // order id, which travels in URLs and push payloads.
        p_pin: generateDeliveryPin(),
        // Provisional: frozen for real at completion, once the tip is known.
        // The fare, and the leg to the shop as the offer stated it — which the
        // database copies onto the delivery from the offer's own row.
        p_earnings_cad: round2((await this.fareFor(route.fareCad, toDropoff, minutes)) + Number(offer.pickupPayCad ?? 0)),
      }),
      (error) => {
        if (error.code === ALREADY_TAKEN) {
          throw new ConflictException(both('Un autre livreur a déjà pris cette course', 'Another courier has already taken this run'));
        }
        // Checked again by the database, under the order's lock: what this
        // method read a moment ago may have changed since (migration 0072).
        if (error.code === ORDER_NOT_WAITING) throw new ConflictException(both(
          'Cette commande n’est plus disponible.',
          'This order is no longer available.'
        ));
        if (error.code === OFFER_GONE) throw new ConflictException(both('Cette offre n’est plus disponible.', 'This offer is no longer available.'));
        throw unexpectedDbError(error);
      }
    );

    // A hand-over: the courier who still has the goods is told who is coming for them.
    if (route.handoverFrom) await this.notify.handoverTaken(orderId, route.handoverFrom, courier.fullName);

    return { orderId, delivery: await this.deliveryFor(orderId) };
  }

  /** A courier passes. The order goes back in the pool and the next tick offers it onward. */
  async decline(courierId: string, offerId: string) {
    const declined = await unwrap<{ id: string }[]>(
      this.db
        .from('dispatch_offers')
        .update({ outcome: 'declined' })
        .eq('id', offerId)
        .eq('courier_id', courierId)
        .is('outcome', null)
        .select('id')
    );
    if (declined.length === 0) throw new NotFoundException(both('Aucune offre en attente à refuser', 'No pending offer to decline'));
    return { declined: true as const };
  }

  private async deliveryFor(orderId: string) {
    const row = await unwrap<Record<string, any> | null>(
      this.db.from('order_deliveries').select('*').eq('order_id', orderId).maybeSingle()
    );
    if (!row) return null;
    const mapped = camelize<Record<string, any>>(row);
    return {
      ...mapped,
      distanceKm: Number(mapped.distanceKm),
      tipCad: Number(mapped.tipCad),
      earningsCad: Number(mapped.earningsCad),
    };
  }
}

/** The TypeScript twin of `distanceKmSql`, for values already in memory. */
export function haversine(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(toRad(aLat)) * Math.cos(toRad(bLat));
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** `dispatch_accept` raises this when another courier claimed the run first. */
const ALREADY_TAKEN = 'SGB07';
/** `dispatch_accept`: the order is no longer `ready` — cancelled, usually — when the courier accepts. */
const ORDER_NOT_WAITING = 'SGB15';
/** `dispatch_accept`: the offer was answered, has expired, or is not this courier's. */
const OFFER_GONE = 'SGB16';

/**
 * ⚠️ Never let `error.message` reach the client: PostgREST echoes constraint
 * names, columns and sometimes offending values. The detail goes to the log.
 */
/** What a courier is told about an offer that already has its answer. */
const ALREADY_ANSWERED: Record<string, Bilingual> = {
  accepted: both('Cette offre a déjà été acceptée', 'This offer was already accepted'),
  declined: both('Cette offre a déjà été refusée', 'This offer was already declined'),
  expired: both('Cette offre a déjà expiré', 'This offer has already expired'),
};

function unexpectedDbError(error: PostgrestError): Error {
  console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
  return new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
}
