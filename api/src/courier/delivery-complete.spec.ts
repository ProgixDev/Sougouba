import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import type { LoyaltyService } from '../loyalty/loyalty.service.js';
import type { SettingsService } from '../loyalty/settings.service.js';
import type { NotifyService } from '../notifications/notify.service.js';
import { DEFAULT_DELIVERY_PRICING } from '../orders/pricing.js';
import { DeliveryService } from './delivery.service.js';

/**
 * What a run pays at the door: the fare kept on the order, the leg to the shop
 * as the offer stated it (migration 0080), and the tip — frozen in the one call
 * that marks the order delivered.
 */
function world(setup: { orderFareCad: number | null; pickupPayCad?: string | null }) {
  const rpc = vi.fn(async (_name: string, _args?: Record<string, unknown>) => ({ data: null, error: null }));
  const from = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      maybeSingle: async () => ({
        data:
          table === 'order_deliveries'
            ? {
                orderId: 'order-1',
                courierId: 'courier-1',
                pickedUpAt: '2026-12-01T15:00:00Z',
                deliveredAt: null,
                distanceKm: '5.00',
                dropoffEtaMin: 12,
                pin: '0427',
                ...(setup.pickupPayCad === undefined ? {} : { pickupPayCad: setup.pickupPayCad }),
                orders: { status: 'out_for_delivery' },
              }
            : { fare: setup.orderFareCad },
        error: null,
      }),
    };
    return q;
  };
  const service = new DeliveryService(
    { rpc, from } as unknown as Db,
    { creditForDeliveredOrder: async () => undefined } as unknown as LoyaltyService,
    { orderStatusChanged: async () => undefined } as unknown as NotifyService,
    { deliveryPricing: async () => DEFAULT_DELIVERY_PRICING } as unknown as SettingsService
  );
  // The view sent back is the whole order, read again — not what is tested here.
  vi.spyOn(service, 'run').mockResolvedValue({} as never);
  const paid = () => rpc.mock.calls.find(([name]) => name === 'delivery_complete')?.[1];
  return { service, paid };
}

describe('what a run pays at the door', () => {
  it('is the order’s fare, the leg to the shop and the tip', async () => {
    // 3 km from a shop 5 km from its customer: 8,00 $ of fare, 2,70 $ for the leg.
    const h = world({ orderFareCad: 8, pickupPayCad: '2.70' });
    await h.service.complete('courier-1', 'order-1', { method: 'pin', pin: '0427', tipCad: 2 });
    expect(h.paid()).toMatchObject({ p_tip_cad: 2, p_earnings_cad: 12.7 });
  });

  it('is the fare and the tip where that leg is not paid', async () => {
    const h = world({ orderFareCad: 8, pickupPayCad: '0.00' });
    await h.service.complete('courier-1', 'order-1', { method: 'pin', pin: '0427', tipCad: 2 });
    expect(h.paid()).toMatchObject({ p_earnings_cad: 10 });
  });

  it('adds the leg to today’s rates for an order that kept no fare', async () => {
    // 3,50 $ + 5 km × 0,90 $, then the leg.
    const h = world({ orderFareCad: null, pickupPayCad: '2.70' });
    await h.service.complete('courier-1', 'order-1', { method: 'pin', pin: '0427' });
    expect(h.paid()).toMatchObject({ p_earnings_cad: 10.7 });
  });
});
