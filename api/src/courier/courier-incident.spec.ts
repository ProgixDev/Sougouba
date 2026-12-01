import { ConflictException, HttpException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import type { LoyaltyService } from '../loyalty/loyalty.service.js';
import type { SettingsService } from '../loyalty/settings.service.js';
import type { NotifyService } from '../notifications/notify.service.js';
import { DEFAULT_DELIVERY_PRICING } from '../orders/pricing.js';
import {
  absentWaitFrom,
  absentWaitLeftMin,
  courierIssueThread,
  DEFAULT_CUSTOMER_ABSENT_WAIT_MIN,
  postCourierIssueMessage,
  type StoredCourierIssueMessage,
} from './courier-issue-thread.js';
import { DeliveryService } from './delivery.service.js';

const ORDER = '7b1c0f4e-3a52-4f0d-9d0a-1f2e3d4c5b6a';
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

describe('the wait at a door nobody opens', () => {
  it('runs five minutes from when the courier said so, when nothing says otherwise', () => {
    const wait = absentWaitFrom('2026-12-01T15:00:00.000Z');
    expect(DEFAULT_CUSTOMER_ABSENT_WAIT_MIN).toBe(5);
    expect(wait).toEqual({ startedAt: '2026-12-01T15:00:00.000Z', minutes: 5, readyAt: '2026-12-01T15:05:00.000Z' });
  });

  it('runs the length it was started with, whatever that was', () => {
    expect(absentWaitFrom('2026-12-01T15:00:00.000Z', 8)).toMatchObject({ minutes: 8, readyAt: '2026-12-01T15:08:00.000Z' });
    // As the database writes a moment: an offset, microseconds.
    expect(absentWaitFrom('2026-12-01T10:00:00.123456-05:00', 3)).toEqual({
      startedAt: '2026-12-01T15:00:00.123Z',
      minutes: 3,
      readyAt: '2026-12-01T15:03:00.123Z',
    });
  });

  it('falls back to five minutes on a figure that cannot be counted with', () => {
    for (const absurd of [null, undefined, 0, -2, Number.NaN, 'soon']) {
      expect(absentWaitFrom('2026-12-01T15:00:00.000Z', absurd).minutes).toBe(5);
    }
  });

  it('counts what is left in whole minutes, rounded up, and stops at none', () => {
    const wait = absentWaitFrom('2026-12-01T15:00:00.000Z');
    expect(absentWaitLeftMin(wait, new Date('2026-12-01T15:00:00.000Z'))).toBe(5);
    // Ten seconds in, there are still "5 minutes" to wait — never a figure that would be over early.
    expect(absentWaitLeftMin(wait, new Date('2026-12-01T15:00:10.000Z'))).toBe(5);
    expect(absentWaitLeftMin(wait, new Date('2026-12-01T15:04:01.000Z'))).toBe(1);
    expect(absentWaitLeftMin(wait, new Date('2026-12-01T15:05:00.000Z'))).toBe(0);
    expect(absentWaitLeftMin(wait, new Date('2026-12-01T16:00:00.000Z'))).toBe(0);
  });
});

describe('an incident read as a conversation', () => {
  const said: StoredCourierIssueMessage[] = [
    { id: 'm1', order_id: ORDER, author: 'admin', body: 'Appelez la boutique.', created_at: '2026-12-01T15:02:00Z' },
    { id: 'm2', order_id: ORDER, author: 'courier', body: 'Elle ne répond pas.', created_at: '2026-12-01T15:03:00Z' },
  ];

  it('is the courier’s first words, what followed, and nothing more while it is open', () => {
    const thread = courierIssueThread({ message: 'Il manque deux articles.', at: '2026-12-01T15:00:00Z' }, said);
    expect(thread.map((m) => [m.id, m.author, m.body])).toEqual([
      ['report', 'courier', 'Il manque deux articles.'],
      ['m1', 'admin', 'Appelez la boutique.'],
      ['m2', 'courier', 'Elle ne répond pas.'],
    ]);
    expect(thread.some((m) => m.closing || m.kind)).toBe(false);
  });

  it('ends on the administrator’s answer, once they closed it', () => {
    const thread = courierIssueThread(
      { message: 'Il manque deux articles.', at: '2026-12-01T15:00:00Z', resolution: 'La boutique a remboursé.', resolvedAt: '2026-12-01T15:10:00Z', resolvedBy: 'admin-1' },
      said
    );
    expect(thread.at(-1)).toEqual({ id: 'resolution', author: 'admin', body: 'La boutique a remboursé.', at: '2026-12-01T15:10:00Z', closing: true });
  });

  it('marks the lines nobody typed, so a screen can say them in its own language', () => {
    const opened = { message: 'Client injoignable à la livraison : le livreur attend à la porte.', at: '2026-12-01T15:00:00Z', automatic: true };
    expect(courierIssueThread(opened)[0].kind).toBe('absent_wait');

    const closedByDelivery = { ...opened, resolution: 'Commande déposée à la porte…', resolvedAt: '2026-12-01T15:06:00Z', resolvedBy: null };
    expect(courierIssueThread(closedByDelivery, [], true).at(-1)).toMatchObject({ closing: true, kind: 'left_at_door' });
    // The customer turned up during the wait: the delivery closed it all the same, the other way.
    expect(courierIssueThread(closedByDelivery, [], false).at(-1)).toMatchObject({ closing: true, kind: 'handed_over' });
  });
});

describe('writing on an incident', () => {
  const post = (error: { code: string; message: string } | null) =>
    postCourierIssueMessage({ rpc: async () => ({ data: null, error }) } as unknown as Db, { orderId: ORDER, author: 'courier', authorId: 'user-1', body: 'x' });

  it('goes through', async () => {
    await expect(post(null)).resolves.toBeUndefined();
  });

  it('is a 404 where there is no incident, and a 409 once it is closed', async () => {
    await expect(post({ code: 'SGB05', message: 'No courier issue on this order' })).rejects.toBeInstanceOf(NotFoundException);
    const closed = await post({ code: 'SGB17', message: 'This incident is closed' }).catch((e: unknown) => e);
    expect(closed).toBeInstanceOf(ConflictException);
    expect((closed as HttpException).message).toContain('clos');
  });

  it('never passes the database’s own words on', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = await post({ code: '42501', message: 'permission denied for table courier_issue_messages' }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(InternalServerErrorException);
    expect((failure as HttpException).message).not.toContain('permission denied');
    log.mockRestore();
  });
});

/**
 * A courier with the order, at the door. `waitStartedAt` is what the delivery
 * holds; `refusal` is what `delivery_customer_absent` raises instead of answering.
 */
function atTheDoor(
  setup: {
    waitStartedAt?: string | null;
    /** The length the running wait started with. */
    waitMin?: number;
    /** The back office's setting today. */
    settingMin?: number;
    refusal?: { code: string; message: string };
    issue?: Record<string, unknown> | null;
  } = {}
) {
  let waitStartedAt = setup.waitStartedAt ?? null;
  const settingMin = setup.settingMin ?? 5;
  let waitMin = setup.waitMin ?? (waitStartedAt ? settingMin : null);
  const rpc = vi.fn(async (name: string, _args?: Record<string, unknown>) => {
    if (name === 'delivery_customer_absent') {
      if (setup.refusal) return { data: null, error: setup.refusal };
      // As the database does: the first call stamps the moment and the length of the day; later ones answer the same.
      if (!waitStartedAt) {
        waitStartedAt = new Date().toISOString();
        waitMin = settingMin;
      }
      return { data: { startedAt: waitStartedAt, minutes: waitMin }, error: null };
    }
    return { data: null, error: null };
  });
  const from = (table: string) => {
    let columns = '';
    const rows = { data: [], error: null };
    const q = {
      select: (asked: string) => ((columns = asked), q),
      eq: () => q,
      in: () => Promise.resolve(rows),
      maybeSingle: async () => {
        if (table === 'order_deliveries') {
          // The wait is read by itself; everything else about the run is the other read.
          if (columns.startsWith('absent_wait_started_at')) return { data: { absent_wait_started_at: waitStartedAt, absent_wait_min: waitMin }, error: null };
          return {
            data: { orderId: ORDER, courierId: 'courier-1', pickedUpAt: minutesAgo(20), deliveredAt: null, distanceKm: '5.00', dropoffEtaMin: 12, pin: '0427', pickupPayCad: '0.00', orders: { status: 'out_for_delivery' } },
            error: null,
          };
        }
        if (table === 'courier_issues') return { data: setup.issue ?? null, error: null };
        return { data: { fare: 8 }, error: null };
      },
    };
    return q;
  };
  const notify = {
    orderStatusChanged: vi.fn(async () => undefined),
    orderLeftAtDoor: vi.fn(async () => undefined),
    courierWaitingAtDoor: vi.fn(async (_orderId: string, _minutes: number) => undefined),
  };
  const service = new DeliveryService(
    { rpc, from, storage: { from: () => ({ exists: async () => ({ data: true }) }) } } as unknown as Db,
    { creditForDeliveredOrder: async () => undefined } as unknown as LoyaltyService,
    notify as unknown as NotifyService,
    { deliveryPricing: async () => DEFAULT_DELIVERY_PRICING, customerAbsentWaitMin: async () => settingMin } as unknown as SettingsService
  );
  // The view sent back is the whole order, read again — not what is tested here.
  vi.spyOn(service, 'run').mockResolvedValue({} as never);
  vi.spyOn((service as unknown as { logger: { warn: () => void } }).logger, 'warn').mockImplementation(() => undefined);
  const completed = () => rpc.mock.calls.find(([name]) => name === 'delivery_complete')?.[1];
  return { service, notify, rpc, completed };
}

const photo = { method: 'photo' as const, imagePath: `${ORDER}/proof.jpg` };

describe('a customer who does not answer the door', () => {
  it('is told the courier is there and for how long — once, however often the courier taps', async () => {
    const h = atTheDoor();
    const first = await h.service.customerAbsent('courier-1', ORDER);
    const again = await h.service.customerAbsent('courier-1', ORDER);

    expect(first.wait).toMatchObject({ minutes: 5 });
    // The same wait, not a fresh one: tapping again neither restarts nor shortens it.
    expect(again.wait).toEqual(first.wait);
    expect(h.notify.courierWaitingAtDoor).toHaveBeenCalledTimes(1);
    expect(h.notify.courierWaitingAtDoor).toHaveBeenCalledWith(ORDER, 5);
  });

  it('waits as long as the back office has set, and the customer is told that figure', async () => {
    const h = atTheDoor({ settingMin: 8 });
    const started = await h.service.customerAbsent('courier-1', ORDER);
    expect(started.wait).toMatchObject({ minutes: 8 });
    expect(Date.parse(started.wait.readyAt) - Date.parse(started.wait.startedAt)).toBe(8 * 60_000);
    expect(started.waitMinutes).toBe(8);
    expect(h.notify.courierWaitingAtDoor).toHaveBeenCalledWith(ORDER, 8);
  });

  it('cannot be said of an order that is not at the door', async () => {
    const h = atTheDoor({ refusal: { code: 'SGB06', message: 'This order is not at the customer’s door' } });
    const refused = await h.service.customerAbsent('courier-1', ORDER).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ConflictException);
    expect((refused as HttpException).getResponse()).toMatchObject({ en: expect.stringContaining('not at the customer’s door') });
    expect(h.notify.courierWaitingAtDoor).not.toHaveBeenCalled();
  });
});

describe('leaving the order at the door', () => {
  it('is refused when the customer was never told: no wait was started', async () => {
    const h = atTheDoor({ waitStartedAt: null });
    const refused = await h.service.complete('courier-1', ORDER, { ...photo, leftAtDoor: true }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ConflictException);
    expect((refused as HttpException).message).toContain('lancez l’attente');
    expect(h.completed()).toBeUndefined();
  });

  it('is refused while the wait runs, and says how long is left', async () => {
    const h = atTheDoor({ waitStartedAt: minutesAgo(2) });
    const refused = await h.service.complete('courier-1', ORDER, { ...photo, leftAtDoor: true }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ConflictException);
    expect((refused as HttpException).getResponse()).toMatchObject({
      message: 'Attendez encore 3 min avant de déposer la commande.',
      en: 'Wait 3 more min before leaving the order.',
    });
    expect(h.completed()).toBeUndefined();
  });

  it('counts a wait at the length it started with, not at today’s setting', async () => {
    // Started at 8 minutes, six minutes ago; the back office has since brought the setting down to 3.
    const h = atTheDoor({ waitStartedAt: minutesAgo(6), waitMin: 8, settingMin: 3 });
    const refused = await h.service.complete('courier-1', ORDER, { ...photo, leftAtDoor: true }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ConflictException);
    expect((refused as HttpException).message).toBe('Attendez encore 2 min avant de déposer la commande.');

    // And the other way round: started at 3, the setting since raised to 20 — the customer was told 3.
    const other = atTheDoor({ waitStartedAt: minutesAgo(4), waitMin: 3, settingMin: 20 });
    await other.service.complete('courier-1', ORDER, { ...photo, leftAtDoor: true });
    expect(other.completed()).toMatchObject({ p_left_at_door: true });
  });

  it('completes the run once the wait is over — paid as any delivery, and the customer told where the order is', async () => {
    const h = atTheDoor({ waitStartedAt: minutesAgo(6) });
    await h.service.complete('courier-1', ORDER, { ...photo, leftAtDoor: true, tipCad: 2 });

    expect(h.completed()).toMatchObject({ p_method: 'photo', p_image_path: `${ORDER}/proof.jpg`, p_left_at_door: true, p_earnings_cad: 10 });
    expect(h.notify.orderLeftAtDoor).toHaveBeenCalledWith(ORDER);
    expect(h.notify.orderStatusChanged).not.toHaveBeenCalled();
  });

  it('is not what an ordinary delivery says: nothing new is sent to the database, and the usual notice goes out', async () => {
    // A customer who turned up during the wait hands over their code as on any day.
    const h = atTheDoor({ waitStartedAt: minutesAgo(1) });
    await h.service.complete('courier-1', ORDER, { method: 'pin', pin: '0427' });

    // The argument is not named at all: a database from before it does not know it.
    expect(h.completed()).not.toHaveProperty('p_left_at_door');
    expect(h.notify.orderStatusChanged).toHaveBeenCalledWith(ORDER, 'delivered');
    expect(h.notify.orderLeftAtDoor).not.toHaveBeenCalled();
  });
});

describe('what the courier reads on their run', () => {
  it('is nothing at all on a run where nothing went wrong', async () => {
    const h = atTheDoor();
    // No wait yet: what it would be is the back office's setting, for the screen to say before asking.
    await expect(h.service.incident('courier-1', ORDER)).resolves.toEqual({ issue: null, wait: null, waitMinutes: 5 });
    await expect(atTheDoor({ settingMin: 12 }).service.incident('courier-1', ORDER)).resolves.toMatchObject({ wait: null, waitMinutes: 12 });
  });

  it('is the incident with its thread, and the wait when there is one', async () => {
    const started = minutesAgo(1);
    const h = atTheDoor({
      waitStartedAt: started,
      issue: { reason: 'customer_absent', message: 'Client injoignable…', at: started, status: 'open', automatic: true, awaiting_courier: false, resolution: null, resolved_at: null, resolved_by: null },
    });
    const read = await h.service.incident('courier-1', ORDER);
    expect(read.wait).toEqual(absentWaitFrom(started, 5));
    expect(read.waitMinutes).toBe(5);
    expect(read.issue).toMatchObject({ reason: 'customer_absent', status: 'open', automatic: true, awaitingCourier: false });
    expect(read.issue?.messages).toEqual([{ id: 'report', author: 'courier', body: 'Client injoignable…', at: started, kind: 'absent_wait' }]);
  });
});
