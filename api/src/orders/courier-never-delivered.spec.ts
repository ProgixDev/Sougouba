import { ConflictException, NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cancelOrderAdminSchema } from '../admin/dto/admin.dto.js';
import { ApprovalsService } from '../admin/approvals.service.js';
import type { Db } from '../db/client.js';
import { courierCopy, merchantCopy } from '../notifications/messages.js';
import { NotifyService } from '../notifications/notify.service.js';
import type { PushMessage, PushService } from '../notifications/push.service.js';
import { deliveryDueAt, notReceivedDelayOf, notReceivedFrom, NOT_RECEIVED_AFTER_MIN } from './not-received.js';
import { OrderCancellationService } from './order-cancellation.service.js';
import { hydrateOrders } from './order-view.js';
import { StalledOrdersService } from './stalled-orders.service.js';

/**
 * A courier who takes an order and disappears (migration 0087).
 *
 * Three things, each tested where it is decided: the customer may say the
 * order has not arrived; the back office, cancelling it, may leave the shop
 * its sale and hold the run against the courier; and a courier's file counts
 * those apart from simple lateness.
 *
 * What the database does with the two decisions — the settlement kept, the
 * stock not put back, the release renamed — is SQL, and was run against the
 * real schema before the migration was applied.
 */

const NOW = Date.parse('2026-12-01T15:00:00Z');
const ORDER_ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

// ── when the customer may say so ────────────────────────────────────────────

describe('when a customer may say the order has not arrived', () => {
  it('is once the delivery is late by the delay after which the courier is reminded', () => {
    expect(notReceivedDelayOf({ delivery_late_remind_min: 15, delivery_late_alert_min: 30 })).toBe(15);
  });

  it('is the team’s delay when the reminder is off, and ten minutes when both are', () => {
    expect(notReceivedDelayOf({ delivery_late_remind_min: 0, delivery_late_alert_min: 25 })).toBe(25);
    expect(notReceivedDelayOf({ delivery_late_remind_min: 0, delivery_late_alert_min: 0 })).toBe(NOT_RECEIVED_AFTER_MIN);
    // A database with no such settings: the customer still has the button.
    expect(notReceivedDelayOf({})).toBe(NOT_RECEIVED_AFTER_MIN);
    expect(notReceivedDelayOf(null)).toBe(NOT_RECEIVED_AFTER_MIN);
  });

  it('counts from the arrival the customer was shown: the pickup plus the estimated travel', () => {
    expect(deliveryDueAt('2026-12-01T14:00:00Z', 12).toISOString()).toBe('2026-12-01T14:12:00.000Z');
    expect(notReceivedFrom('2026-12-01T14:00:00Z', 12, 10).toISOString()).toBe('2026-12-01T14:22:00.000Z');
    // `numeric` reaches the server as a string; an estimate that was never kept counts as none.
    expect(notReceivedFrom('2026-12-01T14:00:00Z', '12', 10).toISOString()).toBe('2026-12-01T14:22:00.000Z');
    expect(notReceivedFrom('2026-12-01T14:00:00Z', null, 10).toISOString()).toBe('2026-12-01T14:10:00.000Z');
  });
});

// ── the customer says it has not arrived ────────────────────────────────────

interface Delivery {
  customerId?: string;
  status?: string;
  /** Minutes ago. `null`: not picked up. */
  pickedUp?: number | null;
  etaMin?: number;
  delivered?: boolean;
  alreadyReported?: boolean;
}

function reporting(setup: {
  delivery?: Delivery | null;
  settings?: Record<string, number>;
  /** Somebody else's write lands first: the report finds nothing left to stamp. */
  lostRace?: boolean;
  staffEmail?: string | null;
}) {
  const d = setup.delivery === undefined ? {} : setup.delivery;
  const stamped: string[] = [];
  const mails: { to: string; subject: string; text: string }[] = [];
  const pushed: { orderId: string; courierId: string }[] = [];

  const row = d && {
    courierId: 'courier-1',
    pickedUpAt: d.pickedUp === null ? null : minutesAgo(d.pickedUp ?? 60),
    deliveredAt: d.delivered ? minutesAgo(1) : null,
    dropoffEtaMin: d.etaMin ?? 12,
    reportedAt: d.alreadyReported ? minutesAgo(3) : null,
    orders: {
      status: d.status ?? 'out_for_delivery',
      customerId: d.customerId ?? 'customer-1',
      customerName: 'Awa Ndiaye',
      totalCad: '42.50',
      vendorId: 'shop-1',
      vendors: { name: 'Saveurs d’Afrique' },
    },
    couriers: { fullName: 'Mohamed' },
  };

  const db = {
    from: (table: string) => {
      if (table === 'platform_settings') {
        const settings = setup.settings ?? { delivery_late_remind_min: 10, delivery_late_alert_min: 20 };
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 1, ...settings }, error: null }) }) }) };
      }
      if (table !== 'order_deliveries') throw new Error(`unexpected table ${table}`);
      let stamp = '';
      const q = {
        update: (patch: Record<string, unknown>) => ((stamp = Object.keys(patch)[0]), q),
        eq: () => q,
        is: () => q,
        maybeSingle: async () => ({ data: row, error: null }),
        select: (columns: string) => {
          // The read asks for the delivery; the two writes ask back only the order's id.
          if (columns !== 'order_id') return q;
          if (stamp === 'customer_reported_at' && setup.lostRace) return Promise.resolve({ data: [], error: null });
          stamped.push(stamp);
          return Promise.resolve({ data: [{ order_id: ORDER_ID }], error: null });
        },
      };
      return q;
    },
  };
  const mail = { send: async (m: { to: string; subject: string; text: string }) => void mails.push(m) };
  const staffEmail = setup.staffEmail === undefined ? 'ops@sougouba.ca' : setup.staffEmail;
  const config = { get: (key: string) => (key === 'STAFF_ALERT_EMAIL' ? (staffEmail ?? undefined) : undefined) };
  const notify = { courierCustomerWaiting: async (orderId: string, courierId: string) => void pushed.push({ orderId, courierId }) };
  // Touching it would be a cancellation: a report decides nothing.
  const cancellation = { bySystem: vi.fn(), byAdmin: vi.fn() };
  const service = new StalledOrdersService(db as unknown as Db, cancellation as never, mail as never, config as never, notify as never);
  for (const level of ['warn', 'error'] as const) {
    vi.spyOn((service as unknown as { logger: Record<string, () => void> }).logger, level).mockImplementation(() => undefined);
  }
  return { service, stamped, mails, pushed, cancellation };
}

describe('a customer saying the order has not arrived', () => {
  it('is recorded, the team told at once and the courier told the customer is waiting', async () => {
    // Picked up an hour ago for a 12-minute trip: 48 minutes late.
    const h = reporting({});
    await expect(h.service.reportNotReceived('customer-1', ORDER_ID)).resolves.toEqual({ reportedAt: new Date(NOW).toISOString() });

    // The report, and the team's stamp — so the minute's sweep does not say it again.
    expect(h.stamped).toEqual(['customer_reported_at', 'delivery_late_alerted_at']);
    expect(h.mails).toHaveLength(1);
    expect(h.mails[0].to).toBe('ops@sougouba.ca');
    expect(h.mails[0].subject).toContain('le client dit ne pas l’avoir reçue');
    expect(h.mails[0].text).toContain('Mohamed');
    expect(h.mails[0].text).toContain('en retard de 48 min');
    expect(h.mails[0].text).toContain('LE CLIENT DIT NE PAS L’AVOIR REÇUE');
    expect(h.pushed).toEqual([{ orderId: ORDER_ID, courierId: 'courier-1' }]);
  });

  it('cancels nothing: a person decides', async () => {
    const h = reporting({});
    await h.service.reportNotReceived('customer-1', ORDER_ID);
    expect(h.cancellation.bySystem).not.toHaveBeenCalled();
    expect(h.cancellation.byAdmin).not.toHaveBeenCalled();
  });

  it('is refused while the courier is within the time, saying how long is left', async () => {
    // Picked up 15 minutes ago for 12: 3 minutes late, the delay is 10.
    const h = reporting({ delivery: { pickedUp: 15 } });
    const refusal = await h.service.reportNotReceived('customer-1', ORDER_ID).catch((e: unknown) => e);
    expect(refusal).toBeInstanceOf(ConflictException);
    expect((refusal as ConflictException).getResponse()).toMatchObject({
      message: expect.stringContaining('dans 7 min'),
      en: expect.stringContaining('in 7 min'),
    });
    expect(h.stamped).toEqual([]);
    expect(h.mails).toEqual([]);
    expect(h.pushed).toEqual([]);
  });

  it('follows the delay set in the back office', async () => {
    // 28 minutes late: enough for a delay of 10, not for one of 30.
    const late28 = { pickedUp: 40 };
    await expect(reporting({ delivery: late28 }).service.reportNotReceived('customer-1', ORDER_ID)).resolves.toBeDefined();
    await expect(
      reporting({ delivery: late28, settings: { delivery_late_remind_min: 30, delivery_late_alert_min: 45 } }).service.reportNotReceived('customer-1', ORDER_ID)
    ).rejects.toThrow('dans 2 min');
  });

  it('is refused on an order that is not on the road', async () => {
    for (const delivery of [{ status: 'ready', pickedUp: null }, { status: 'delivered', delivered: true }, { status: 'cancelled' }] as Delivery[]) {
      const h = reporting({ delivery });
      await expect(h.service.reportNotReceived('customer-1', ORDER_ID)).rejects.toThrow('pas en cours de livraison');
      expect(h.stamped).toEqual([]);
    }
  });

  it('is said once: a second time is told the team already has it', async () => {
    const h = reporting({ delivery: { alreadyReported: true } });
    await expect(h.service.reportNotReceived('customer-1', ORDER_ID)).rejects.toThrow('déjà signalé');
    expect(h.mails).toEqual([]);
    expect(h.pushed).toEqual([]);
  });

  it('answers somebody else’s order, and one with no courier, like one that does not exist', async () => {
    await expect(reporting({ delivery: { customerId: 'someone-else' } }).service.reportNotReceived('customer-1', ORDER_ID)).rejects.toBeInstanceOf(NotFoundException);
    await expect(reporting({ delivery: null }).service.reportNotReceived('customer-1', ORDER_ID)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('tells nobody when the order was delivered in the second it took', async () => {
    const h = reporting({ lostRace: true });
    await expect(h.service.reportNotReceived('customer-1', ORDER_ID)).rejects.toBeInstanceOf(ConflictException);
    expect(h.mails).toEqual([]);
    expect(h.pushed).toEqual([]);
  });

  it('still records it, and still tells the courier, when no address is set for the team', async () => {
    const h = reporting({ staffEmail: null });
    await expect(h.service.reportNotReceived('customer-1', ORDER_ID)).resolves.toBeDefined();
    expect(h.stamped).toContain('customer_reported_at');
    expect(h.mails).toEqual([]);
    expect(h.pushed).toHaveLength(1);
  });
});

describe('the back office’s list of late deliveries', () => {
  function listing(settings: Record<string, number>) {
    const asked: Record<string, unknown>[] = [];
    const db = {
      rpc: async (_name: string, args: Record<string, unknown>) => {
        asked.push(args);
        return {
          data: [
            { order_id: 'a', courier_id: 'c', courier_name: 'Mohamed', vendor_id: 'v', vendor_name: 'Shop', customer_name: 'Awa', total_cad: 10, picked_up_at: '', due_at: '', late_min: 4, reminded: false, alerted: true, has_open_issue: false, customer_reported: true },
          ],
          error: null,
        };
      },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 1, ...settings }, error: null }) }) }) }),
    };
    const service = new StalledOrdersService(db as unknown as Db, {} as never, {} as never, {} as never, {} as never);
    return { service, asked };
  }

  it('says which ones the customer reported', async () => {
    const h = listing({ delivery_late_remind_min: 10, delivery_late_alert_min: 20 });
    const { deliveries } = await h.service.listLateDeliveries();
    expect(deliveries[0]).toMatchObject({ orderId: 'a', lateMin: 4, customerReported: true });
    expect(h.asked[0]).toMatchObject({ p_min_late_min: 20 });
  });

  it('still lists a reported delivery when both late-delivery steps are switched off', async () => {
    const h = listing({ delivery_late_remind_min: 0, delivery_late_alert_min: 0 });
    const { deliveries } = await h.service.listLateDeliveries();
    // Asked for a lateness no delivery reaches: only what a customer reported comes back.
    expect(Number(h.asked[0].p_min_late_min)).toBeGreaterThan(100_000);
    expect(deliveries).toHaveLength(1);
  });
});

// ── the back office cancels it ──────────────────────────────────────────────

function cancelling(answer: Record<string, unknown>) {
  const rpc: { name: string; args: Record<string, unknown> }[] = [];
  const told: Record<string, unknown>[] = [];
  const refunds: { unwind: boolean }[] = [];
  const order = {
    id: ORDER_ID,
    status: 'out_for_delivery',
    customerId: 'customer-1',
    vendorId: 'shop-1',
    totalCad: '129.13',
    refundedAt: null,
    stripePaymentIntentId: 'pi_1',
    merchantPaidCad: '0.00',
  };
  const db = {
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: order, error: null }) };
      return q;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpc.push({ name, args });
      return { data: name === 'admin_order_cancel' ? answer : true, error: null };
    },
  };
  const payments = {
    refundCancelledOrder: async (_intent: string, _cents: number, opts: { unwind: boolean }) => {
      refunds.push({ unwind: opts.unwind });
      return 're_1';
    },
  };
  const receipts = { orderRefunded: async () => undefined };
  const notify = { orderCancelled: async (_id: string, event: Record<string, unknown>) => void told.push(event) };
  const service = new OrderCancellationService(db as unknown as Db, payments as never, receipts as never, notify as never);
  vi.spyOn((service as unknown as { logger: Record<string, () => void> }).logger, 'log').mockImplementation(() => undefined);
  const cancelArgs = () => rpc.find((call) => call.name === 'admin_order_cancel')?.args;
  return { service, rpc, told, refunds, cancelArgs };
}

describe('the back office cancelling an order the courier left with', () => {
  it('takes the two decisions, both optional', () => {
    expect(cancelOrderAdminSchema.safeParse({ reason: 'Livreur injoignable' }).success).toBe(true);
    expect(cancelOrderAdminSchema.parse({ reason: 'Livreur injoignable', shopKeepsSale: true, courierAtFault: true })).toEqual({
      reason: 'Livreur injoignable',
      shopKeepsSale: true,
      courierAtFault: true,
    });
    expect(cancelOrderAdminSchema.safeParse({ reason: 'Livreur injoignable', shopKeepsSale: 'oui' }).success).toBe(false);
  });

  it('leaves the shop its sale and holds the run against the courier, when it says so', async () => {
    const h = cancelling({ courierId: 'courier-1', pickedUp: true, shopKeepsCad: '113.15', courierAtFault: true });
    const outcome = await h.service.byAdmin('admin-1', ORDER_ID, 'Le livreur a disparu avec la commande', { shopKeepsSale: true, courierAtFault: true });

    expect(h.cancelArgs()).toMatchObject({ p_admin_id: 'admin-1', p_order_id: ORDER_ID, p_from: 'out_for_delivery', p_keep_sale: true, p_courier_at_fault: true });
    // The customer is refunded in full all the same: the cost is the platform's, not theirs.
    expect(outcome).toMatchObject({ refund: 'refunded', refundAmountCad: 129.13, shopKeepsCad: 113.15, courierAtFault: true, courierId: 'courier-1' });
    expect(h.refunds).toHaveLength(1);
    // …and the shop is told its sale stands.
    expect(h.told[0]).toMatchObject({ by: 'admin', saleKept: true, courierId: 'courier-1' });
  });

  it('calls the database exactly as before when neither is asked for', async () => {
    const h = cancelling({ courierId: 'courier-1', pickedUp: true, shopKeepsCad: null, courierAtFault: false });
    const outcome = await h.service.byAdmin('admin-1', ORDER_ID, 'Client injoignable');

    // No new argument: a database the migration has not reached answers this call.
    expect(Object.keys(h.cancelArgs() ?? {}).sort()).toEqual(['p_admin_id', 'p_from', 'p_order_id', 'p_reason']);
    expect(outcome).toMatchObject({ shopKeepsCad: null, courierAtFault: false });
    expect(h.told[0]).not.toHaveProperty('saleKept');
  });

  it('reports that nothing was kept when the database kept nothing — the order had not been picked up', async () => {
    const h = cancelling({ courierId: 'courier-1', pickedUp: false, shopKeepsCad: null, courierAtFault: false });
    const outcome = await h.service.byAdmin('admin-1', ORDER_ID, 'Annulée avant le ramassage', { shopKeepsSale: true, courierAtFault: true });
    expect(outcome).toMatchObject({ shopKeepsCad: null, courierAtFault: false });
    expect(h.told[0]).not.toHaveProperty('saleKept');
  });

  it('can keep the sale without blaming the courier', async () => {
    const h = cancelling({ courierId: 'courier-1', pickedUp: true, shopKeepsCad: 113.15, courierAtFault: false });
    await h.service.byAdmin('admin-1', ORDER_ID, 'Accident du livreur', { shopKeepsSale: true });
    expect(h.cancelArgs()).toMatchObject({ p_keep_sale: true });
    expect(h.cancelArgs()).not.toHaveProperty('p_courier_at_fault');
  });
});

// ── who is told ─────────────────────────────────────────────────────────────

describe('what people are told', () => {
  it('tells the shop its sale stands, instead of a bare cancellation', () => {
    const kept = merchantCopy.orderCancelled({ ref: '#A1B2', by: 'admin', saleKept: true }, 'fr');
    expect(kept.title).toBe('Commande annulée');
    expect(kept.body).toContain('Votre vente vous reste acquise');
    expect(merchantCopy.orderCancelled({ ref: '#A1B2', by: 'admin', saleKept: true }, 'en').body).toContain('You keep the sale');
    // Unchanged without it.
    expect(merchantCopy.orderCancelled({ ref: '#A1B2', by: 'admin' }, 'fr').body).toBe('Sougouba a annulé la commande #A1B2.');
  });

  it('sends the shop that sentence when the cancellation kept its sale, and the bare one when it did not', async () => {
    const bodyToShop = async (saleKept: boolean) => {
      const send = vi.fn(async (_userIds: string[], _message: PushMessage) => undefined);
      const order = { id: ORDER_ID, customerId: 'customer-1', totalCad: '42.36', vendor: { name: 'Saveurs d’Afrique', ownerId: 'owner-1' }, items: [{ qty: 1 }] };
      const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: order, error: null }) }) }) }) };
      const event = { by: 'admin' as const, refunded: true, ...(saleKept ? { saleKept: true } : {}) };
      await new NotifyService(db as unknown as Db, { send } as unknown as PushService).orderCancelled(ORDER_ID, event);
      const toShop = send.mock.calls.find(([userIds]) => userIds.includes('owner-1'));
      return toShop?.[1].content('fr').body;
    };
    expect(await bodyToShop(true)).toContain('Votre vente vous reste acquise');
    expect(await bodyToShop(false)).not.toContain('Votre vente vous reste acquise');
  });

  it('tells the courier the customer is waiting, in their language', () => {
    expect(courierCopy.customerWaiting({ ref: '#A1B2' }, 'fr')).toEqual({
      title: 'Le client attend sa commande',
      body: expect.stringContaining('le client signale ne pas l’avoir reçue'),
    });
    expect(courierCopy.customerWaiting({ ref: '#A1B2' }, 'en').title).toBe('The customer is waiting for their order');
  });

  it('sends that to the courier’s own account, opening the run, with no switch to turn it off', async () => {
    const send = vi.fn(async (_userIds: string[], _message: PushMessage) => undefined);
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { userId: 'courier-user-1' }, error: null }) }) }) }) };
    const notify = new NotifyService(db as unknown as Db, { send } as unknown as PushService);
    await notify.courierCustomerWaiting(ORDER_ID, 'courier-1');

    expect(send).toHaveBeenCalledTimes(1);
    const [userIds, message] = send.mock.calls[0];
    expect(userIds).toEqual(['courier-user-1']);
    expect(message.url).toBe(`/(courier)/delivery/${ORDER_ID}`);
    expect(message.category).toBeUndefined();
  });

  it('sends nothing for a courier who is not there any more', async () => {
    const send = vi.fn(async () => undefined);
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) };
    const notify = new NotifyService(db as unknown as Db, { send } as unknown as PushService);
    await expect(notify.courierCustomerWaiting(ORDER_ID, 'courier-1')).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });
});

// ── the courier's file ──────────────────────────────────────────────────────

describe('a courier’s file', () => {
  function counting(result: { count: number | null; error: { message: string } | null }) {
    const asked: Record<string, unknown> = {};
    const db = {
      from: (table: string) => {
        asked.table = table;
        const q = {
          select: () => q,
          eq: (column: string, value: unknown) => ((asked[column] = value), q),
          then: (resolve: (value: unknown) => void) => resolve(result),
        };
        return q;
      },
    };
    const service = Object.create(ApprovalsService.prototype) as ApprovalsService;
    (service as unknown as { db: unknown }).db = db;
    const count = () => (service as unknown as { notDeliveredCount(id: string): Promise<number | null> }).notDeliveredCount('courier-1');
    return { count, asked };
  }

  it('counts the orders they picked up and did not deliver, apart from lateness', async () => {
    const h = counting({ count: 2, error: null });
    await expect(h.count()).resolves.toBe(2);
    // Only the runs a cancellation held against them — not every order cancelled under them.
    expect(h.asked).toMatchObject({ table: 'delivery_releases', courier_id: 'courier-1', reason: 'not_delivered' });
  });

  it('says nothing rather than zero when it cannot be counted', async () => {
    await expect(counting({ count: null, error: { message: 'boom' } }).count()).resolves.toBeNull();
    await expect(counting({ count: null, error: null }).count()).resolves.toBe(0);
  });
});

// ── the shop's own view of the order ────────────────────────────────────────

describe('the shop’s share of a cancelled order', () => {
  /** A database that has nothing but which of the orders asked about left the shop its sale. */
  function world(kept: string[], opts: { noColumn?: boolean } = {}) {
    const asked: string[] = [];
    const db = {
      from: (table: string) => {
        asked.push(table);
        const result =
          table !== 'order_settlements'
            ? { data: [], error: null }
            : opts.noColumn
              ? { data: null, error: { code: '42703', message: 'column order_settlements.sale_kept_at does not exist' } }
              : { data: kept.map((order_id) => ({ order_id })), error: null };
        const q: Record<string, unknown> = { then: (resolve: (value: unknown) => void) => resolve(result) };
        for (const method of ['select', 'in', 'eq', 'not', 'order']) q[method] = () => q;
        return q;
      },
    } as unknown as Db;
    return { db, asked };
  }
  // 100 $ of goods at 12 % commission, 14.98 $ of taxes: the shop's part is 102.98 $.
  const order = (id: string, status: string) => ({
    id,
    status,
    vendor_id: 'shop-1',
    customer_id: 'customer-1',
    subtotal_cad: '100.00',
    gst_cad: '5.00',
    qst_cad: '9.98',
    delivery_fee_cad: '6.00',
    total_cad: '120.98',
    commission_rate: '0.12',
    commission_cad: '12.00',
    coupon_discount_cad: null,
    // A cancelled order is refunded in full, kept or not.
    refunded_at: status === 'cancelled' ? '2026-12-01T15:00:00Z' : null,
    refund_amount_cad: status === 'cancelled' ? '120.98' : null,
    created_at: '2026-12-01T13:00:00Z',
  });
  const shares = async (db: Db, rows: Record<string, unknown>[]) =>
    (await hydrateOrders(db, rows, { revealPin: false, courierCard: false, shopShare: true })).map(
      (view) => (view as unknown as { shopShare: { shareCad: number; saleKept: boolean; refundWithheldCad: number } }).shopShare
    );

  it('is nothing — unless the sale was kept, and then the whole of it', async () => {
    const w = world(['kept']);
    const [lost, kept, delivered] = await shares(w.db, [order('lost', 'cancelled'), order('kept', 'cancelled'), order('done', 'delivered')]);

    expect(lost).toMatchObject({ shareCad: 0, saleKept: false });
    // The customer's refund is the platform's: nothing of it comes off the shop.
    expect(kept).toMatchObject({ shareCad: 102.98, saleKept: true, refundWithheldCad: 0 });
    expect(delivered).toMatchObject({ shareCad: 102.98, saleKept: false });
  });

  it('is not looked up when nothing on the page was cancelled', async () => {
    const w = world([]);
    await shares(w.db, [order('done', 'delivered')]);
    expect(w.asked).not.toContain('order_settlements');
  });

  it('is nothing against a database that cannot say a sale was kept', async () => {
    const w = world(['kept'], { noColumn: true });
    const [kept] = await shares(w.db, [order('kept', 'cancelled')]);
    expect(kept).toMatchObject({ shareCad: 0, saleKept: false });
  });
});
