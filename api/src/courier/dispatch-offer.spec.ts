import { ConflictException, InternalServerErrorException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import type { NotifyService } from '../notifications/notify.service.js';
import { DispatchService } from './dispatch.service.js';
import type { GeoService, RoadLeg } from '../geo/geo.service.js';
import type { SettingsService } from '../loyalty/settings.service.js';
import { DEFAULT_DELIVERY_PRICING, type DeliveryPricing } from '../orders/pricing.js';

/**
 * A cancelled order is neither offered nor taken (migration 0072).
 *
 * The database decides, with the order's row locked — `dispatch_offer` answers
 * with no id when it made no offer, `dispatch_accept` refuses with a code. What
 * is tested here is that the service believes it: nobody is told about an
 * offer that was not made, and a refusal reaches the courier as one.
 */
const WAITING = {
  order_id: 'order-1',
  vendor_id: 'shop-1',
  pickup_lat: 45.5,
  pickup_lng: -73.57,
  dropoff_lat: 45.52,
  dropoff_lng: -73.58,
};

const LIVE_OFFER = {
  id: 'offer-1',
  orderId: 'order-1',
  expiresAt: new Date(Date.now() + 20_000).toISOString(),
  outcome: null,
  distanceToPickupKm: '1.20',
  distanceToDropoffKm: '3.40',
  pickupPayCad: '1.08',
};

/** One courier near the shop, as the database proposes them: nearest by the straight line first. */
const ONE_CANDIDATE = [{ id: 'courier-1', vehicle: 'car', distance_to_pickup_km: 1.2345, lat: 45.51, lng: -73.575 }];

function world(
  setup: {
    offerId?: string | null;
    refusal?: { code: string; message: string };
    candidates?: Record<string, unknown>[];
    /** What Mapbox answers for the road from each candidate to the shop; null: it did not answer. */
    roadLegs?: (RoadLeg | null)[] | null;
    /** The fare kept on the order when it was placed. None unless given. */
    orderFareCad?: number;
    /** How deliveries are priced. The defaults — by bands — unless given. */
    pricing?: DeliveryPricing;
  } = {}
) {
  const rpc = vi.fn(async (name: string, _args?: Record<string, unknown>) => {
    switch (name) {
      case 'dispatch_expire_lapsed':
        return { data: 0, error: null };
      case 'dispatch_waiting_orders':
        return { data: [WAITING], error: null };
      case 'dispatch_next_courier':
        return { data: setup.candidates ?? ONE_CANDIDATE, error: null };
      case 'dispatch_offer':
        return { data: setup.offerId === undefined ? 'offer-1' : setup.offerId, error: null };
      case 'dispatch_accept':
        return setup.refusal ? { data: null, error: setup.refusal } : { data: 'order-1', error: null };
      default:
        throw new Error(`unexpected rpc ${name}`);
    }
  });
  const from = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      maybeSingle: async () => ({
        data:
          table === 'dispatch_offers'
            ? LIVE_OFFER
            : table === 'orders'
              ? { km: '3.40', min: 9, fare: setup.orderFareCad ?? null }
              : { order_id: 'order-1', distance_km: '3.40', tip_cad: '0', earnings_cad: '7.50' },
        error: null,
      }),
      single: async () => ({ data: { vehicle: 'car' }, error: null }),
    };
    return q;
  };
  const offerMade = vi.fn(async () => undefined);
  // Unless a fare is kept on the order, the run is priced on the rates the back office holds — the defaults, unless given.
  const settings = { deliveryPricing: async () => setup.pricing ?? DEFAULT_DELIVERY_PRICING } as unknown as SettingsService;
  const roadLegsTo = vi.fn(async () => setup.roadLegs ?? null);
  const service = new DispatchService(
    { rpc, from } as unknown as Db,
    { offerMade } as unknown as NotifyService,
    settings,
    { roadLegsTo } as unknown as GeoService
  );
  return { service, rpc, offerMade, roadLegsTo };
}

describe('offering a waiting order', () => {
  it('is done by the database, and the courier is told once it has made the offer', async () => {
    const h = world();
    await expect(h.service.tick()).resolves.toEqual({ expired: 0, offered: 1 });

    const call = h.rpc.mock.calls.find(([name]) => name === 'dispatch_offer');
    expect(call?.[1]).toMatchObject({
      p_order_id: 'order-1',
      p_courier_id: 'courier-1',
      p_vendor_id: 'shop-1',
      // Mapbox was not asked for an answer here: the straight line (1,2345 km)
      // lengthened to what the road usually is, rounded as it is stored.
      p_distance_to_pickup_km: 1.67,
    });
    expect(h.offerMade).toHaveBeenCalledTimes(1);
    expect(h.offerMade).toHaveBeenCalledWith(expect.objectContaining({ courierId: 'courier-1', vendorId: 'shop-1' }));
  });

  it('tells nobody when the order was cancelled between the list and the offer', async () => {
    // The database answers with no id: it looked at the order again, and it is no longer waiting.
    const h = world({ offerId: null });
    await expect(h.service.tick()).resolves.toEqual({ expired: 0, offered: 0 });
    expect(h.offerMade).not.toHaveBeenCalled();
  });
});

describe('choosing the courier by the road', () => {
  // Two couriers near a shop by the river: the first is nearest as the crow
  // flies but on the other bank; the second is a short drive away.
  const ACROSS_THE_RIVER = { id: 'courier-far-by-road', vehicle: 'car', distance_to_pickup_km: 1.0, lat: 45.53, lng: -73.55 };
  const SAME_BANK = { id: 'courier-near-by-road', vehicle: 'car', distance_to_pickup_km: 1.5, lat: 45.5, lng: -73.58 };
  const offered = (h: ReturnType<typeof world>) => h.rpc.mock.calls.find(([name]) => name === 'dispatch_offer')?.[1];

  it('asks the database for the nearest few, and Mapbox for the road from each to the shop', async () => {
    const h = world({ candidates: [ACROSS_THE_RIVER, SAME_BANK], roadLegs: [{ distanceKm: 6.4, durationMin: 14 }, { distanceKm: 1.9, durationMin: 5 }] });
    await h.service.tick();
    expect(h.rpc.mock.calls.find(([name]) => name === 'dispatch_next_courier')?.[1]).toMatchObject({ p_limit: 8 });
    expect(h.roadLegsTo).toHaveBeenCalledWith({ lat: WAITING.pickup_lat, lng: WAITING.pickup_lng }, [
      { lat: 45.53, lng: -73.55 },
      { lat: 45.5, lng: -73.58 },
    ]);
  });

  it('offers the run to the nearest by road, not as the crow flies — and states the road distance', async () => {
    const h = world({ candidates: [ACROSS_THE_RIVER, SAME_BANK], roadLegs: [{ distanceKm: 6.4, durationMin: 14 }, { distanceKm: 1.9, durationMin: 5 }] });
    await expect(h.service.tick()).resolves.toEqual({ expired: 0, offered: 1 });
    expect(offered(h)).toMatchObject({ p_courier_id: 'courier-near-by-road', p_distance_to_pickup_km: 1.9 });
    expect(h.offerMade).toHaveBeenCalledWith(expect.objectContaining({ courierId: 'courier-near-by-road', distanceToPickupKm: 1.9 }));
  });

  it('keeps the straight line’s nearest when the road agrees with it', async () => {
    const h = world({ candidates: [ACROSS_THE_RIVER, SAME_BANK], roadLegs: [{ distanceKm: 1.4, durationMin: 4 }, { distanceKm: 2.2, durationMin: 6 }] });
    await h.service.tick();
    expect(offered(h)).toMatchObject({ p_courier_id: 'courier-far-by-road', p_distance_to_pickup_km: 1.4 });
  });

  it('falls back to the straight line’s nearest when Mapbox does not answer — at the road’s usual length', async () => {
    const h = world({ candidates: [ACROSS_THE_RIVER, SAME_BANK], roadLegs: null });
    await expect(h.service.tick()).resolves.toEqual({ expired: 0, offered: 1 });
    // 1 km as the crow flies × 1,35.
    expect(offered(h)).toMatchObject({ p_courier_id: 'courier-far-by-road', p_distance_to_pickup_km: 1.35 });
  });

  it('passes over a courier no road joins to the shop', async () => {
    const h = world({ candidates: [ACROSS_THE_RIVER, SAME_BANK], roadLegs: [null, { distanceKm: 1.9, durationMin: 5 }] });
    await h.service.tick();
    expect(offered(h)).toMatchObject({ p_courier_id: 'courier-near-by-road' });
  });

  it('does not ask Mapbox when the database gives no positions (before migration 0079)', async () => {
    const h = world({ candidates: [{ id: 'courier-1', vehicle: 'car', distance_to_pickup_km: 1.2345 }] });
    await h.service.tick();
    expect(h.roadLegsTo).not.toHaveBeenCalled();
    expect(offered(h)).toMatchObject({ p_courier_id: 'courier-1', p_distance_to_pickup_km: 1.67 });
  });

  it('offers nothing, and asks Mapbox nothing, when no courier is eligible', async () => {
    const h = world({ candidates: [] });
    await expect(h.service.tick()).resolves.toEqual({ expired: 0, offered: 0 });
    expect(h.roadLegsTo).not.toHaveBeenCalled();
  });
});

describe('paying the leg to the shop', () => {
  // A courier 3 km by road from a shop whose order is 8,00 $ of fare.
  const THREE_KM_AWAY = [{ id: 'courier-1', vehicle: 'car', distance_to_pickup_km: 2.2, lat: 45.51, lng: -73.575 }];
  const ROAD = [{ distanceKm: 3, durationMin: 8 }];
  const offered = (h: ReturnType<typeof world>) => h.rpc.mock.calls.find(([name]) => name === 'dispatch_offer')?.[1];

  it('offers the fare plus the kilometres to the shop, while the fee is by bands', async () => {
    const h = world({ candidates: THREE_KM_AWAY, roadLegs: ROAD, orderFareCad: 8 });
    await h.service.tick();
    // 3 km × 0,90 $ on top of the order's 8,00 $.
    expect(offered(h)).toMatchObject({ p_distance_to_pickup_km: 3, p_pickup_pay_cad: 2.7, p_pickup_paid_km: 3, p_estimated_earnings_cad: 10.7 });
    expect(h.offerMade).toHaveBeenCalledWith(expect.objectContaining({ earningsCad: 10.7 }));
  });

  it('counts the minutes to the shop once a minute has a price', async () => {
    const pricing = { ...DEFAULT_DELIVERY_PRICING, rates: { baseFareCad: 3.5, perKmCad: 0.9, perMinCad: 0.25 } };
    const h = world({ candidates: THREE_KM_AWAY, roadLegs: ROAD, orderFareCad: 8, pricing });
    await h.service.tick();
    // 3 × 0,90 $ + 8 min × 0,25 $.
    expect(offered(h)).toMatchObject({ p_pickup_pay_cad: 4.7, p_estimated_earnings_cad: 12.7 });
  });

  it('offers the fare alone when the shopper pays the courier’s fare', async () => {
    const pricing: DeliveryPricing = { ...DEFAULT_DELIVERY_PRICING, mode: 'courier_fare' };
    const h = world({ candidates: THREE_KM_AWAY, roadLegs: ROAD, orderFareCad: 8, pricing });
    await h.service.tick();
    expect(offered(h)).toMatchObject({ p_distance_to_pickup_km: 3, p_pickup_pay_cad: 0, p_pickup_paid_km: 0, p_estimated_earnings_cad: 8 });
  });

  it('pays 5 km of the leg at most, and still states how far the shop is', async () => {
    const h = world({ candidates: THREE_KM_AWAY, roadLegs: [{ distanceKm: 15, durationMin: 30 }], orderFareCad: 8 });
    await h.service.tick();
    // 15 km away by road: 5 km × 0,90 $ on top of the order's 8,00 $.
    expect(offered(h)).toMatchObject({ p_distance_to_pickup_km: 15, p_pickup_pay_cad: 4.5, p_pickup_paid_km: 5, p_estimated_earnings_cad: 12.5 });
  });

  it('takes that ceiling from the back office', async () => {
    const pricing: DeliveryPricing = { ...DEFAULT_DELIVERY_PRICING, pickupMaxKm: 8 };
    const h = world({ candidates: THREE_KM_AWAY, roadLegs: [{ distanceKm: 15, durationMin: 30 }], orderFareCad: 8, pricing });
    await h.service.tick();
    // 8 km × 0,90 $.
    expect(offered(h)).toMatchObject({ p_pickup_pay_cad: 7.2, p_pickup_paid_km: 8, p_estimated_earnings_cad: 15.2 });
  });

  it('pays no leg when the back office sets the ceiling to 0', async () => {
    const pricing: DeliveryPricing = { ...DEFAULT_DELIVERY_PRICING, pickupMaxKm: 0 };
    const h = world({ candidates: THREE_KM_AWAY, roadLegs: ROAD, orderFareCad: 8, pricing });
    await h.service.tick();
    expect(offered(h)).toMatchObject({ p_pickup_pay_cad: 0, p_pickup_paid_km: 0, p_estimated_earnings_cad: 8 });
  });

  it('pays the road’s usual length when Mapbox does not answer', async () => {
    const h = world({ candidates: [{ ...THREE_KM_AWAY[0], distance_to_pickup_km: 2 }], roadLegs: null, orderFareCad: 8 });
    await h.service.tick();
    // 2 km as the crow flies × 1,35 = 2,7 km, × 0,90 $.
    expect(offered(h)).toMatchObject({ p_distance_to_pickup_km: 2.7, p_pickup_pay_cad: 2.43, p_estimated_earnings_cad: 10.43 });
  });

  it('keeps what the offer stated when the courier accepts', async () => {
    const h = world({ orderFareCad: 8 });
    await h.service.accept('courier-1', 'offer-1');
    // The order's 8,00 $ and the offer's 1,08 $ for the leg — not a second look at the map.
    expect(h.rpc.mock.calls.find(([name]) => name === 'dispatch_accept')?.[1]).toMatchObject({ p_earnings_cad: 9.08 });
    expect(h.roadLegsTo).not.toHaveBeenCalled();
  });
});

describe('a courier accepting an offer', () => {
  it('gets the run when the database grants it', async () => {
    const h = world();
    await expect(h.service.accept('courier-1', 'offer-1')).resolves.toMatchObject({ orderId: 'order-1' });
  });

  it.each([
    ['SGB15', 'the order was cancelled since the offer was shown', 'Cette commande n’est plus disponible.'],
    ['SGB16', 'the offer expired or was answered meanwhile', 'Cette offre n’est plus disponible.'],
    // Said by the service, in the caller's language — not passed through from the database, which writes it in English only.
    ['SGB07', 'another courier took it first', 'Un autre livreur a déjà pris cette course'],
  ])('is refused, and told so, when %s: %s', async (code, _why, message) => {
    const h = world({ refusal: { code, message: 'Another courier has already taken this run' } });
    const attempt = h.service.accept('courier-1', 'offer-1');
    await expect(attempt).rejects.toBeInstanceOf(ConflictException);
    await expect(attempt).rejects.toThrow(message);
  });

  it('does not pass a database error it does not know on to the courier', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const h = world({ refusal: { code: '42501', message: 'permission denied for table order_deliveries' } });
    const attempt = h.service.accept('courier-1', 'offer-1');
    await expect(attempt).rejects.toBeInstanceOf(InternalServerErrorException);
    await expect(attempt).rejects.toThrow('La requête à la base de données a échoué');
    log.mockRestore();
  });
});
