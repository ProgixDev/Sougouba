import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { PayoutsService } from '../billing/payouts.service.js';
import type { Db } from '../db/client.js';
import type { GeoService } from '../geo/geo.service.js';
import type { SettingsService } from '../loyalty/settings.service.js';
import { courierCopy, customerCopy } from '../notifications/messages.js';
import { NotifyService } from '../notifications/notify.service.js';
import type { PushMessage, PushService } from '../notifications/push.service.js';
import { OrderCancellationService } from '../orders/order-cancellation.service.js';
import { hydrateOrders } from '../orders/order-view.js';
import { DEFAULT_DELIVERY_PRICING } from '../orders/pricing.js';
import { StalledOrdersService } from '../orders/stalled-orders.service.js';
import { courierFare } from './courier-pay.js';
import { DispatchService } from './dispatch.service.js';
import { requestHandoverSchema } from './dto/courier.dto.js';
import { distanceDonePay } from './handover-pay.js';
import { HandoverService } from './handover.service.js';

/**
 * A courier who breaks down with the order (migration 0088).
 *
 * The courier says they cannot go on; the back office sends another courier;
 * the first is paid for the distance done; the order is collected where the
 * goods are. Each is tested where it is decided.
 *
 * What the database does with it — the run ended and recorded, the order back
 * to `ready` at its new pickup, the pay counted in what is owed, the stock left
 * out and the shop's sale kept if nobody comes — is SQL, and was run against
 * the real schema before the migration was applied.
 */

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const SHOP = { lat: 45.5264, lng: -73.7142 };
const CUSTOMER = { lat: 45.56, lng: -73.6 };
const BROKE_DOWN_AT = { lat: 45.5301, lng: -73.6012 };

// ── the distance done ───────────────────────────────────────────────────────

describe('what an interrupted run pays', () => {
  // A run agreed at 10,00 $ for 5 km, plus 1,50 $ for the leg to the shop.
  const run = { earningsCad: 11.5, pickupPayCad: 1.5, distanceKm: 5 };

  it('is the leg to the shop, whole, and the fare in the proportion of the road done', () => {
    // 3 km of 5: three fifths of 10,00 $, and the 1,50 $.
    expect(distanceDonePay(run, 3)).toEqual({ doneKm: 3, payCad: 7.5 });
  });

  it('is only the leg to the shop for a courier who broke down at its door', () => {
    expect(distanceDonePay(run, 0)).toEqual({ doneKm: 0, payCad: 1.5 });
  });

  it('is never more than the run would have paid, wherever the phone says it is', () => {
    // Past the customer's door: the whole run, not more.
    expect(distanceDonePay(run, 9)).toEqual({ doneKm: 5, payCad: 11.5 });
  });

  it('is never less than nothing', () => {
    expect(distanceDonePay(run, -2)).toEqual({ doneKm: 0, payCad: 1.5 });
    expect(distanceDonePay(run, Number.NaN)).toEqual({ doneKm: 0, payCad: 1.5 });
  });

  it('is the whole fare on a run with no distance on record: it cannot be divided', () => {
    expect(distanceDonePay({ earningsCad: 8, pickupPayCad: 0, distanceKm: 0 }, 2)).toEqual({ doneKm: 0, payCad: 8 });
  });

  it('is rounded to the cent', () => {
    // A third of 10,00 $.
    expect(distanceDonePay({ earningsCad: 10, pickupPayCad: 0, distanceKm: 3 }, 1).payCad).toBe(3.33);
  });
});

// ── what the courier sends ──────────────────────────────────────────────────

describe('a courier saying they cannot go on', () => {
  it('gives a reason from the three, with a sentence only for “other”', () => {
    expect(requestHandoverSchema.safeParse({ reason: 'breakdown' }).success).toBe(true);
    expect(requestHandoverSchema.safeParse({ reason: 'accident' }).success).toBe(true);
    expect(requestHandoverSchema.safeParse({ reason: 'other' }).success).toBe(false);
    expect(requestHandoverSchema.safeParse({ reason: 'other', note: 'Vélo volé devant moi' }).success).toBe(true);
    // The reasons for giving a run back before the pickup are not reasons here.
    expect(requestHandoverSchema.safeParse({ reason: 'too_far' }).success).toBe(false);
    expect(requestHandoverSchema.safeParse({}).success).toBe(false);
  });

  it('may say where the phone is, on this planet', () => {
    expect(requestHandoverSchema.safeParse({ reason: 'breakdown', lat: 45.53, lng: -73.6 }).success).toBe(true);
    expect(requestHandoverSchema.safeParse({ reason: 'breakdown', lat: 145, lng: -73.6 }).success).toBe(false);
  });
});

function world(
  setup: {
    /** The run as the database holds it. `null`: nobody has the order. */
    run?: Record<string, unknown> | null;
    /** The phone's last position on the run. */
    ping?: { lat: number; lng: number; recordedAt: string } | null;
    refusal?: { code: string; message: string };
    staffEmail?: string | null;
    mailFails?: boolean;
    /** What the courier still holds, as `orders` answers it. */
    held?: Record<string, unknown> | null;
  } = {}
) {
  const rpc = vi.fn(async (name: string, _args?: Record<string, unknown>) => {
    if (setup.refusal) return { data: null, error: setup.refusal };
    if (name === 'delivery_request_handover') return { data: { requestedAt: '2026-12-01T15:00:00Z', lat: 45.5301, lng: -73.6012 }, error: null };
    if (name === 'admin_delivery_handover') return { data: { courierId: 'courier-1' }, error: null };
    throw new Error(`unexpected rpc ${name}`);
  });
  const run =
    setup.run === undefined
      ? {
          courierId: 'courier-1',
          pickedUpAt: '2026-12-01T14:40:00Z',
          deliveredAt: null,
          distanceKm: '5.00',
          earningsCad: '11.50',
          pickupPayCad: '1.50',
          requestedAt: '2026-12-01T15:00:00Z',
          requestLat: BROKE_DOWN_AT.lat,
          requestLng: BROKE_DOWN_AT.lng,
          orders: { status: 'out_for_delivery', dropoffLat: CUSTOMER.lat, dropoffLng: CUSTOMER.lng, vendors: { shopLat: SHOP.lat, shopLng: SHOP.lng } },
        }
      : setup.run;
  const from = (table: string) => {
    const data =
      table === 'order_deliveries'
        ? run
        : table === 'courier_locations'
          ? (setup.ping ?? null)
          : table === 'couriers'
            ? { fullName: 'Mohamed Kaba', phone: '514 555-0142' }
            : table === 'orders'
              ? (setup.held !== undefined ? setup.held : { customerName: 'Awa Ndiaye', vendors: { name: 'Saveurs d’Afrique' } })
              : null;
    const q: Record<string, unknown> = { maybeSingle: async () => ({ data, error: null }) };
    for (const method of ['select', 'eq', 'not', 'order', 'limit']) q[method] = () => q;
    return q;
  };
  // The road: 3 km done from the shop, 4 km left to the customer.
  const routeBetween = vi.fn(async (a: { lat: number }, _b: { lat: number }) =>
    a.lat === SHOP.lat ? { distanceKm: 3, durationMin: 8, source: 'mapbox' } : { distanceKm: 4, durationMin: 11, source: 'mapbox' }
  );
  const notify = { handoverDecided: vi.fn(async () => undefined) };
  const mails: { to: string; subject: string; text: string }[] = [];
  const mail = {
    send: async (m: { to: string; subject: string; text: string }) => {
      if (setup.mailFails) throw new Error('smtp down');
      mails.push(m);
    },
  };
  const staffEmail = setup.staffEmail === undefined ? 'ops@sougouba.ca' : setup.staffEmail;
  const config = { get: (key: string) => (key === 'STAFF_ALERT_EMAIL' ? (staffEmail ?? undefined) : undefined) };
  const service = new HandoverService({ rpc, from } as unknown as Db, { routeBetween } as unknown as GeoService, notify as never, mail as never, config as never);
  for (const level of ['warn', 'error'] as const) {
    vi.spyOn((service as unknown as { logger: Record<string, () => void> }).logger, level).mockImplementation(() => undefined);
  }
  const call = (name: string) => rpc.mock.calls.find(([called]) => called === name)?.[1];
  return { service, rpc, call, routeBetween, notify, mails };
}

describe('the courier’s request', () => {
  it('is recorded with the reason, the note and the phone’s position — and the team is told at once', async () => {
    const h = world();
    await expect(
      h.service.request('courier-1', ORDER_ID, { reason: 'breakdown', note: 'Pneu crevé sur Jean-Talon', lat: 45.5301, lng: -73.6012 })
    ).resolves.toEqual({ requestedAt: '2026-12-01T15:00:00Z' });

    expect(h.call('delivery_request_handover')).toEqual({
      p_order_id: ORDER_ID,
      p_courier_id: 'courier-1',
      p_reason: 'breakdown',
      p_note: 'Pneu crevé sur Jean-Talon',
      p_lat: 45.5301,
      p_lng: -73.6012,
    });
    expect(h.mails).toHaveLength(1);
    expect(h.mails[0].to).toBe('ops@sougouba.ca');
    expect(h.mails[0].subject).toContain('le livreur ne peut plus livrer (panne ou crevaison)');
    expect(h.mails[0].text).toContain('Mohamed Kaba');
    expect(h.mails[0].text).toContain('Saveurs d’Afrique');
    expect(h.mails[0].text).toContain('Pneu crevé sur Jean-Talon');
    expect(h.mails[0].text).toContain('514 555-0142');
    expect(h.mails[0].text).toContain('https://www.google.com/maps?q=45.5301,-73.6012');
    // …and what can be done about it.
    expect(h.mails[0].text).toContain('« Envoyer un autre livreur »');
  });

  it('leaves the position to the database when the phone sent none: the last one it reported', async () => {
    const h = world();
    await h.service.request('courier-1', ORDER_ID, { reason: 'accident' });
    const args = h.call('delivery_request_handover') ?? {};
    expect(args).not.toHaveProperty('p_lat');
    expect(args).not.toHaveProperty('p_lng');
  });

  it('decides nothing: no courier is sent, nobody but the team is told', async () => {
    const h = world();
    await h.service.request('courier-1', ORDER_ID, { reason: 'breakdown' });
    expect(h.call('admin_delivery_handover')).toBeUndefined();
    expect(h.notify.handoverDecided).not.toHaveBeenCalled();
  });

  it('is refused before the pickup — the run is simply given back — and said in both languages', async () => {
    const h = world({ refusal: { code: 'SGB06', message: 'This order is not being carried' } });
    const refusal = await h.service.request('courier-1', ORDER_ID, { reason: 'breakdown' }).catch((e: unknown) => e);
    expect(refusal).toBeInstanceOf(ConflictException);
    expect((refusal as ConflictException).getResponse()).toMatchObject({
      message: expect.stringContaining('rendez simplement la course'),
      en: expect.stringContaining('hand the run back'),
    });
    expect(h.mails).toEqual([]);
  });

  it('answers somebody else’s run like one that does not exist, and a second request that the team has it', async () => {
    await expect(world({ refusal: { code: 'SGB05', message: 'x' } }).service.request('courier-9', ORDER_ID, { reason: 'breakdown' })).rejects.toBeInstanceOf(
      NotFoundException
    );
    await expect(world({ refusal: { code: 'SGB18', message: 'x' } }).service.request('courier-1', ORDER_ID, { reason: 'breakdown' })).rejects.toThrow(
      'déjà signalé'
    );
  });

  it('does not pass a database error it does not know on to the courier', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const h = world({ refusal: { code: '23514', message: 'violates check constraint "order_deliveries_handover_reason_check"' } });
    const refusal = await h.service.request('courier-1', ORDER_ID, { reason: 'breakdown' }).catch((e: Error) => e);
    expect(String((refusal as Error).message)).not.toContain('constraint');
  });

  it('is recorded whether or not the email leaves, and without one when no address is set', async () => {
    await expect(world({ mailFails: true }).service.request('courier-1', ORDER_ID, { reason: 'breakdown' })).resolves.toBeDefined();
    const silent = world({ staffEmail: null });
    await expect(silent.service.request('courier-1', ORDER_ID, { reason: 'breakdown' })).resolves.toBeDefined();
    expect(silent.mails).toEqual([]);
  });
});

// ── the back office sends another courier ───────────────────────────────────

describe('the back office sending another courier', () => {
  it('ends the first run paid for the distance done, and puts the order where the goods are', async () => {
    const h = world();
    await expect(h.service.sendAnotherCourier('admin-1', ORDER_ID)).resolves.toEqual({ courierId: 'courier-1', payCad: 7.5, doneKm: 3, leftKm: 4 });

    // The road, both ways from where the courier is: done from the shop, left to the customer.
    expect(h.routeBetween).toHaveBeenCalledWith(SHOP, BROKE_DOWN_AT);
    expect(h.routeBetween).toHaveBeenCalledWith(BROKE_DOWN_AT, CUSTOMER);
    expect(h.call('admin_delivery_handover')).toEqual({
      p_admin_id: 'admin-1',
      p_order_id: ORDER_ID,
      p_lat: BROKE_DOWN_AT.lat,
      p_lng: BROKE_DOWN_AT.lng,
      // What the next courier is offered and paid on.
      p_distance_km: 4,
      p_duration_min: 11,
      // 3 km of 5 at 10,00 $, and the 1,50 $ of the leg to the shop.
      p_done_km: 3,
      p_pay_cad: 7.5,
    });
    // The customer and the courier holding the order are told.
    expect(h.notify.handoverDecided).toHaveBeenCalledWith(ORDER_ID, 'courier-1');
  });

  it('takes the phone’s last position when it is fresher than the request’s — the courier walked on', async () => {
    const walkedTo = { lat: 45.54, lng: -73.6 };
    const h = world({ ping: { ...walkedTo, recordedAt: '2026-12-01T15:06:00Z' } });
    await h.service.sendAnotherCourier('admin-1', ORDER_ID);
    expect(h.call('admin_delivery_handover')).toMatchObject({ p_lat: walkedTo.lat, p_lng: walkedTo.lng });
  });

  it('keeps the request’s position when the phone went quiet before it', async () => {
    const h = world({ ping: { lat: 45.52, lng: -73.7, recordedAt: '2026-12-01T14:50:00Z' } });
    await h.service.sendAnotherCourier('admin-1', ORDER_ID);
    expect(h.call('admin_delivery_handover')).toMatchObject({ p_lat: BROKE_DOWN_AT.lat, p_lng: BROKE_DOWN_AT.lng });
  });

  it('works without the courier having asked in the app, from where their phone last was', async () => {
    const phoned = world({
      run: {
        courierId: 'courier-1',
        pickedUpAt: '2026-12-01T14:40:00Z',
        deliveredAt: null,
        distanceKm: '5.00',
        earningsCad: '11.50',
        pickupPayCad: '1.50',
        requestedAt: null,
        requestLat: null,
        requestLng: null,
        orders: { status: 'out_for_delivery', dropoffLat: CUSTOMER.lat, dropoffLng: CUSTOMER.lng, vendors: { shopLat: SHOP.lat, shopLng: SHOP.lng } },
      },
      ping: { ...BROKE_DOWN_AT, recordedAt: '2026-12-01T15:02:00Z' },
    });
    await expect(phoned.service.sendAnotherCourier('admin-1', ORDER_ID)).resolves.toMatchObject({ payCad: 7.5 });
  });

  it('is refused when nobody knows where the goods are: there is nowhere to send anyone', async () => {
    const h = world({
      run: {
        courierId: 'courier-1',
        pickedUpAt: '2026-12-01T14:40:00Z',
        deliveredAt: null,
        distanceKm: '5.00',
        earningsCad: '11.50',
        pickupPayCad: '1.50',
        requestedAt: null,
        requestLat: null,
        requestLng: null,
        orders: { status: 'out_for_delivery', dropoffLat: CUSTOMER.lat, dropoffLng: CUSTOMER.lng, vendors: { shopLat: SHOP.lat, shopLng: SHOP.lng } },
      },
      ping: null,
    });
    await expect(h.service.sendAnotherCourier('admin-1', ORDER_ID)).rejects.toThrow('position du livreur est inconnue');
    expect(h.call('admin_delivery_handover')).toBeUndefined();
    expect(h.notify.handoverDecided).not.toHaveBeenCalled();
  });

  it('is refused on an order that is not on the road', async () => {
    const atTheShop = world({
      run: { courierId: 'courier-1', pickedUpAt: null, deliveredAt: null, orders: { status: 'ready', vendors: { shopLat: 1, shopLng: 1 } } },
    });
    await expect(atTheShop.service.sendAnotherCourier('admin-1', ORDER_ID)).rejects.toThrow('pas de relais à organiser');
    await expect(world({ run: null }).service.sendAnotherCourier('admin-1', ORDER_ID)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('tells nobody when the order moved in the second it took', async () => {
    const h = world({ refusal: { code: 'SGB04', message: 'The order status changed' } });
    await expect(h.service.sendAnotherCourier('admin-1', ORDER_ID)).rejects.toBeInstanceOf(ConflictException);
    expect(h.notify.handoverDecided).not.toHaveBeenCalled();
  });
});

describe('what the first courier still holds', () => {
  it('is the order, since when, and who is coming once somebody accepted', async () => {
    const held = { id: ORDER_ID, since: '2026-12-01T15:05:00Z', vendors: { name: 'Saveurs d’Afrique' }, delivery: null };
    await expect(world({ held }).service.heldBy('courier-1')).resolves.toEqual({
      orderId: ORDER_ID,
      vendorName: 'Saveurs d’Afrique',
      since: '2026-12-01T15:05:00Z',
      takenBy: null,
    });
    const taken = { ...held, delivery: [{ pickedUpAt: null, courier: { fullName: 'Fatou Sow', phone: '450 555-0133' } }] };
    await expect(world({ held: taken }).service.heldBy('courier-1')).resolves.toMatchObject({ takenBy: { fullName: 'Fatou Sow', phone: '450 555-0133' } });
  });

  it('is nothing for a courier who holds no order', async () => {
    await expect(world({ held: null }).service.heldBy('courier-1')).resolves.toBeNull();
  });
});

// ── dispatch: the second courier ────────────────────────────────────────────

function dispatching(order: Record<string, unknown>) {
  const rpc = vi.fn(async (name: string, _args?: Record<string, unknown>) => {
    switch (name) {
      case 'dispatch_expire_lapsed':
        return { data: 0, error: null };
      case 'dispatch_waiting_orders':
        // The database gives the place the goods are as the pickup of a handed-over order.
        return { data: [{ order_id: 'order-1', vendor_id: 'shop-1', pickup_lat: 45.53, pickup_lng: -73.6, dropoff_lat: 45.56, dropoff_lng: -73.6 }], error: null };
      case 'dispatch_next_courier':
        return { data: [{ id: 'courier-2', vehicle: 'car', distance_to_pickup_km: 1, lat: 45.53, lng: -73.61 }], error: null };
      case 'dispatch_offer':
        return { data: 'offer-1', error: null };
      case 'dispatch_accept':
        return { data: 'order-1', error: null };
      default:
        throw new Error(`unexpected rpc ${name}`);
    }
  });
  const offer = { id: 'offer-1', orderId: 'order-1', expiresAt: new Date(Date.now() + 20_000).toISOString(), outcome: null, distanceToPickupKm: '1.35', distanceToDropoffKm: '4.00', pickupPayCad: '1.22' };
  const from = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      maybeSingle: async () => ({ data: table === 'dispatch_offers' ? offer : table === 'orders' ? order : { order_id: 'order-1', distance_km: '4', tip_cad: '0', earnings_cad: '8' }, error: null }),
      single: async () => ({ data: { vehicle: 'car', fullName: 'Fatou Sow' }, error: null }),
    };
    return q;
  };
  const notify = { offerMade: vi.fn(async () => undefined), handoverTaken: vi.fn(async () => undefined) };
  const settings = { deliveryPricing: async () => DEFAULT_DELIVERY_PRICING } as unknown as SettingsService;
  const service = new DispatchService({ rpc, from } as unknown as Db, notify as unknown as NotifyService, settings, { roadLegsTo: async () => null } as unknown as GeoService);
  const call = (name: string) => rpc.mock.calls.find(([called]) => called === name)?.[1] as Record<string, number> | undefined;
  return { service, call, notify };
}

describe('the courier who takes over', () => {
  // The order was placed for 11,45 km at a fare of 14,00 $; 4 km are left from where the first courier stopped.
  const handedOver = { km: '11.45', min: 25, fare: 14, handoverAt: '2026-12-01T15:05:00Z', handoverKm: '4.00', handoverMin: 11, handoverFrom: 'courier-1' };

  it('is offered the road that is left, paid at today’s rates on it — not the whole order’s fare', async () => {
    const h = dispatching(handedOver);
    await h.service.tick();
    const offered = h.call('dispatch_offer');
    expect(offered?.p_distance_to_dropoff_km).toBe(4);
    const fare = courierFare(4, 11, DEFAULT_DELIVERY_PRICING.rates);
    expect(offered?.p_estimated_earnings_cad).toBeCloseTo(fare + (offered?.p_pickup_pay_cad ?? 0), 2);
    // The order's own 14,00 $ was the whole trip's.
    expect(offered?.p_estimated_earnings_cad).toBeLessThan(14);
  });

  it('is offered an ordinary order as before: its own road, its own fare', async () => {
    const h = dispatching({ km: '11.45', min: 25, fare: 14 });
    await h.service.tick();
    const offered = h.call('dispatch_offer');
    expect(offered?.p_distance_to_dropoff_km).toBe(11.45);
    expect(offered?.p_estimated_earnings_cad).toBeCloseTo(14 + (offered?.p_pickup_pay_cad ?? 0), 2);
  });

  it('accepting tells the courier who still has the order who is coming', async () => {
    const h = dispatching(handedOver);
    await h.service.accept('courier-2', 'offer-1');
    expect(h.notify.handoverTaken).toHaveBeenCalledWith('order-1', 'courier-1', 'Fatou Sow');
    // …on the kilometres left, at today's rates.
    expect(h.call('dispatch_accept')).toMatchObject({ p_distance_km: 4, p_dropoff_eta_min: 11 });
  });

  it('accepting an ordinary order tells no other courier anything', async () => {
    const h = dispatching({ km: '11.45', min: 25, fare: 14 });
    await h.service.accept('courier-2', 'offer-1');
    expect(h.notify.handoverTaken).not.toHaveBeenCalled();
  });
});

// ── what each reader of the order is shown ──────────────────────────────────

describe('the order, once handed over', () => {
  function db() {
    return {
      from: (table: string) => {
        const result = { data: table === 'couriers' ? [{ id: 'courier-1', fullName: 'Mohamed Kaba', phone: '514 555-0142' }] : [], error: null };
        const q: Record<string, unknown> = { then: (resolve: (value: unknown) => void) => resolve(result) };
        for (const method of ['select', 'in', 'eq', 'not', 'order']) q[method] = () => q;
        return q;
      },
    } as unknown as Db;
  }
  const order = (status: string, handover = true) => ({
    id: ORDER_ID,
    status,
    vendor_id: 'shop-1',
    customer_id: 'customer-1',
    subtotal_cad: '100.00',
    gst_cad: '5.00',
    qst_cad: '9.98',
    delivery_fee_cad: '6.00',
    total_cad: '120.98',
    created_at: '2026-12-01T13:00:00Z',
    ...(handover
      ? { handover_at: '2026-12-01T15:05:00Z', handover_courier_id: 'courier-1', handover_lat: 45.5301, handover_lng: -73.6012, handover_distance_km: '4.00', handover_duration_min: 11 }
      : { handover_at: null, handover_courier_id: null, handover_lat: null, handover_lng: null, handover_distance_km: null, handover_duration_min: null }),
  });
  const view = async (row: Record<string, unknown>, opts: { handoverContact?: boolean } = {}) =>
    (await hydrateOrders(db(), [row], { revealPin: false, courierCard: false, ...opts }))[0] as unknown as Record<string, unknown>;

  it('says where the goods wait, and that they still do — to the customer and the shop, with no name', async () => {
    const seen = await view(order('ready'));
    expect(seen.handover).toEqual({ at: '2026-12-01T15:05:00Z', lat: 45.5301, lng: -73.6012, pending: true });
    // Who has the goods, and their phone, is for the courier collecting them alone.
    expect(seen.handover).not.toHaveProperty('from');
  });

  it('gives the courier coming for them who has them, and their phone', async () => {
    const seen = await view(order('ready'), { handoverContact: true });
    expect(seen.handover).toMatchObject({ pending: true, from: { fullName: 'Mohamed Kaba', phone: '514 555-0142' } });
  });

  it('is no longer pending once the next courier has the order', async () => {
    expect((await view(order('out_for_delivery'))).handover).toMatchObject({ pending: false });
  });

  it('is null on an order that was never handed over, and the raw columns never show', async () => {
    const plain = await view(order('ready', false));
    expect(plain.handover).toBeNull();
    for (const seen of [plain, await view(order('ready'))]) {
      for (const column of ['handoverAt', 'handoverCourierId', 'handoverLat', 'handoverLng', 'handoverDistanceKm', 'handoverDurationMin']) {
        expect(seen, column).not.toHaveProperty(column);
      }
    }
  });
});

// ── the first courier's pay ─────────────────────────────────────────────────

describe('what the first courier is owed', () => {
  function payouts(setup: { runs: number[]; interrupted: number[] | null }) {
    const db = {
      from: (table: string) => {
        const result =
          table === 'order_deliveries'
            ? { data: setup.runs.map((cad) => ({ earningsCad: String(cad) })), error: null }
            : setup.interrupted === null
              ? { data: null, error: { code: '42703', message: 'column delivery_releases.pay_cad does not exist' } }
              : { data: setup.interrupted.map((cad) => ({ pay_cad: String(cad) })), error: null };
        const q: Record<string, unknown> = { then: (resolve: (value: unknown) => void) => resolve(result) };
        for (const method of ['select', 'eq', 'not', 'is', 'gt']) q[method] = () => q;
        return q;
      },
    };
    return new PayoutsService(db as unknown as Db, {} as never);
  }

  it('counts the distance done on an interrupted run with the delivered ones, and says it apart', async () => {
    await expect(payouts({ runs: [18.74, 10.7], interrupted: [5.32] }).pendingFor('courier-1')).resolves.toEqual({
      pendingCad: 34.76,
      runCount: 2,
      interruptedCad: 5.32,
    });
  });

  it('is the delivered runs alone for a courier who never broke down — and against a database with no such pay', async () => {
    await expect(payouts({ runs: [18.74], interrupted: [] }).pendingFor('courier-1')).resolves.toEqual({ pendingCad: 18.74, runCount: 1, interruptedCad: 0 });
    await expect(payouts({ runs: [18.74], interrupted: null }).pendingFor('courier-1')).resolves.toMatchObject({ pendingCad: 18.74, interruptedCad: 0 });
  });
});

// ── the lists the back office works from ────────────────────────────────────

describe('the back office’s lists', () => {
  function lists(rows: { late: Record<string, unknown>[]; waiting?: Record<string, unknown>[] }) {
    const stamped: string[] = [];
    const reminders: string[] = [];
    const db = {
      rpc: async (name: string) => ({ data: name === 'deliveries_running_late' ? rows.late : (rows.waiting ?? []), error: null }),
      from: (table: string) => {
        if (table === 'platform_settings') {
          const settings = { id: 1, delivery_late_remind_min: 10, delivery_late_alert_min: 20, no_courier_alert_min: 15, no_courier_cancel_min: 60 };
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: settings, error: null }) }) }) };
        }
        let stamp = '';
        const q = {
          update: (patch: Record<string, unknown>) => ((stamp = Object.keys(patch)[0]), q),
          eq: () => q,
          is: () => q,
          select: async () => (stamped.push(stamp), { data: [{ order_id: 'a' }], error: null }),
        };
        return q;
      },
    };
    const notify = { courierDeliveryLate: async (orderId: string) => void reminders.push(orderId) };
    const mails: unknown[] = [];
    const service = new StalledOrdersService(
      db as unknown as Db,
      {} as never,
      { send: async (m: unknown) => void mails.push(m) } as never,
      { get: () => 'ops@sougouba.ca' } as never,
      notify as never
    );
    vi.spyOn((service as unknown as { logger: Record<string, () => void> }).logger, 'warn').mockImplementation(() => undefined);
    return { service, stamped, reminders, mails };
  }
  const late = (extra: Record<string, unknown>) => ({
    order_id: 'a', courier_id: 'c', courier_name: 'Mohamed', vendor_id: 'v', vendor_name: 'Shop', customer_name: 'Awa', total_cad: 10,
    picked_up_at: '', due_at: '', late_min: 30, reminded: false, alerted: false, has_open_issue: false, customer_reported: false, ...extra,
  });

  it('show a delivery whose courier cannot go on, and why', async () => {
    const h = lists({ late: [late({ late_min: 2, handover_requested: true, handover_reason: 'breakdown' })] });
    const { deliveries } = await h.service.listLateDeliveries();
    expect(deliveries[0]).toMatchObject({ orderId: 'a', handoverRequested: true, handoverReason: 'breakdown' });
  });

  it('do not remind a courier who already said they cannot go on that they are late — nor tell the team twice', async () => {
    const h = lists({ late: [late({ handover_requested: true, handover_reason: 'breakdown' })] });
    await expect(h.service.sweepLateDeliveries()).resolves.toEqual({ reminded: 0, alerted: 0 });
    expect(h.reminders).toEqual([]);
    expect(h.stamped).toEqual([]);
    expect(h.mails).toEqual([]);
  });

  it('still remind and report an ordinary late delivery', async () => {
    const h = lists({ late: [late({})] });
    await expect(h.service.sweepLateDeliveries()).resolves.toEqual({ reminded: 1, alerted: 1 });
  });

  it('mark a waiting order whose goods are in the street, not at the shop', async () => {
    const waiting = { order_id: 'a', vendor_id: 'v', vendor_name: 'Shop', customer_name: 'Awa', total_cad: 10, waiting_since: '', waiting_min: 20, alerted: false, offers: 1 };
    const h = lists({ late: [], waiting: [{ ...waiting, handover: true }, { ...waiting, order_id: 'b' }] });
    const { orders } = await h.service.list();
    expect(orders.map((o) => [o.orderId, o.handover])).toEqual([['a', true], ['b', false]]);
  });
});

// ── who is told ─────────────────────────────────────────────────────────────

describe('what people are told', () => {
  function notifier(courierUserId: string | null = 'courier-user-1') {
    const send = vi.fn(async (_userIds: string[], _message: PushMessage) => undefined);
    const order = { id: ORDER_ID, customerId: 'customer-1', totalCad: '42.36', vendor: { name: 'Saveurs d’Afrique', ownerId: 'owner-1' }, items: [{ qty: 1 }] };
    const db = {
      from: (table: string) => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === 'couriers' ? (courierUserId ? { userId: courierUserId } : null) : order, error: null }) }) }),
      }),
    };
    const to = (userId: string) => send.mock.calls.find(([userIds]) => userIds.includes(userId))?.[1];
    return { notify: new NotifyService(db as unknown as Db, { send } as unknown as PushService), send, to };
  }

  it('tells the customer another courier takes over — whatever notifications they turned off — and the first courier to stay put', async () => {
    const h = notifier();
    await h.notify.handoverDecided(ORDER_ID, 'courier-1');

    const customer = h.to('customer-1');
    expect(customer?.content('fr')).toEqual({
      title: 'Un autre livreur prend le relais',
      body: expect.stringContaining('votre livreur a eu un problème en route'),
    });
    expect(customer?.content('en').title).toBe('Another courier is taking over');
    expect(customer?.url).toBe(`/(customer)/order/${ORDER_ID}`);
    // No category: no switch of theirs filters it.
    expect(customer?.category).toBeUndefined();

    const courier = h.to('courier-user-1');
    expect(courier?.content('fr').body).toContain('gardez-la avec vous et restez sur place');
    expect(courier?.category).toBeUndefined();
  });

  it('tells the first courier who is coming, and that the distance done is paid', async () => {
    const h = notifier();
    await h.notify.handoverTaken(ORDER_ID, 'courier-1', 'Fatou Sow');
    const push = h.to('courier-user-1');
    expect(push?.content('fr')).toEqual({
      title: 'Fatou Sow vient chercher la commande',
      body: expect.stringContaining('payée pour la distance parcourue'),
    });
    expect(push?.content('en').title).toBe('Fatou Sow is coming for the order');
  });

  it('tells the courier who still holds the order when it is cancelled: nobody is coming', async () => {
    const h = notifier();
    await h.notify.orderCancelled(ORDER_ID, { by: 'system', reason: 'no_courier', refunded: true, holderId: 'courier-1' });
    expect(h.to('courier-user-1')?.content('fr').body).toContain('personne ne viendra la chercher');
  });

  it('breaks nothing for a courier whose account is gone', async () => {
    const h = notifier(null);
    await expect(h.notify.handoverTaken(ORDER_ID, 'courier-1', 'Fatou Sow')).resolves.toBeUndefined();
    await expect(h.notify.handoverDecided(ORDER_ID, 'courier-1')).resolves.toBeUndefined();
    // The customer is still told.
    expect(h.send).toHaveBeenCalledTimes(1);
  });

  it('says it in both languages', () => {
    expect(customerCopy.courierChanging({ ref: '#A1B2', vendor: 'Shop' }, 'en').body).toContain('Another courier is collecting your order');
    expect(courierCopy.handoverDecided({ ref: '#A1B2' }, 'en').body).toContain('keep it with you');
    expect(courierCopy.heldOrderCancelled({ ref: '#A1B2' }, 'en').body).toContain('nobody is coming for it');
  });
});

// ── cancelling an order that waits in the street ────────────────────────────

describe('cancelling an order that waits for its second courier', () => {
  function cancelling(answer: Record<string, unknown>) {
    const told: Record<string, unknown>[] = [];
    const order = { id: ORDER_ID, status: 'ready', customerId: 'customer-1', vendorId: 'shop-1', totalCad: '129.13', refundedAt: null, stripePaymentIntentId: 'pi_1', merchantPaidCad: '0.00' };
    const db = {
      from: () => {
        const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: order, error: null }) };
        return q;
      },
      rpc: async (name: string) => ({ data: name === 'order_cancel' || name === 'admin_order_cancel' ? answer : true, error: null }),
    };
    const service = new OrderCancellationService(
      db as unknown as Db,
      { refundCancelledOrder: async () => 're_1' } as never,
      { orderRefunded: async () => undefined } as never,
      { orderCancelled: async (_id: string, event: Record<string, unknown>) => void told.push(event) } as never
    );
    vi.spyOn((service as unknown as { logger: Record<string, () => void> }).logger, 'log').mockImplementation(() => undefined);
    return { service, told };
  }

  it('by the timer, when nobody took it: the shop keeps its sale and the courier holding it is told', async () => {
    // Nobody had accepted: no courier is released, but one still has the goods.
    const h = cancelling({ courierId: null, pickedUp: true, heldBy: 'courier-1', shopKeepsCad: '113.15' });
    await expect(h.service.bySystem(ORDER_ID, 'no_courier')).resolves.toMatchObject({ refund: 'refunded', refundAmountCad: 129.13 });
    expect(h.told[0]).toMatchObject({ by: 'system', reason: 'no_courier', refunded: true, saleKept: true, holderId: 'courier-1' });
  });

  it('of an ordinary order tells no holder: the courier released is the one who had it', async () => {
    const h = cancelling({ courierId: 'courier-1', pickedUp: true, heldBy: 'courier-1', shopKeepsCad: null });
    await h.service.byAdmin('admin-1', ORDER_ID, 'Client injoignable');
    expect(h.told[0]).not.toHaveProperty('holderId');
    expect(h.told[0]).not.toHaveProperty('saleKept');
  });
});
