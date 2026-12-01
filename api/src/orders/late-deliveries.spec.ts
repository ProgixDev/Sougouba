import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import { SettingsService } from '../loyalty/settings.service.js';
import { NotifyService } from '../notifications/notify.service.js';
import type { PushMessage, PushService } from '../notifications/push.service.js';
import { StalledOrdersService } from './stalled-orders.service.js';

/**
 * A delivery that does not end (migration 0086): the courier has the order and
 * is past the arrival estimated when they accepted. The courier is reminded,
 * then the team is told — each once — and nothing is ever cancelled.
 */

type Row = {
  order_id: string;
  courier_id?: string;
  courier_name?: string;
  vendor_name?: string;
  total_cad?: number;
  late_min: number;
  reminded?: boolean;
  alerted?: boolean;
  has_open_issue?: boolean;
};

function world(setup: {
  /** `null` for a database from before the two delays. */
  settings?: { delivery_late_remind_min: number; delivery_late_alert_min: number } | null;
  deliveries?: Row[];
  staffEmail?: string;
  /** The stamps another sweep lands first: `order:stamp`. */
  lost?: string[];
  rpcError?: { code: string; message: string };
}) {
  const settings = setup.settings === undefined ? { delivery_late_remind_min: 10, delivery_late_alert_min: 20 } : setup.settings;
  const asked: Record<string, unknown>[] = [];
  const stamped: string[] = [];
  const mails: { to: string; subject: string; text: string }[] = [];
  const reminders: { orderId: string; courierId: string; lateMin: number }[] = [];
  const lost = new Set(setup.lost ?? []);

  const db = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name !== 'deliveries_running_late') throw new Error(`unexpected rpc ${name}`);
      asked.push(args);
      if (setup.rpcError) return { data: null, error: setup.rpcError };
      const min = Number(args.p_min_late_min);
      const max = args.p_max_late_min == null ? Infinity : Number(args.p_max_late_min);
      const rows = (setup.deliveries ?? [])
        .filter((d) => d.late_min >= min && d.late_min < max)
        .map((d) => ({
          order_id: d.order_id,
          courier_id: d.courier_id ?? 'courier-1',
          courier_name: d.courier_name ?? 'Mohamed',
          vendor_id: 'shop-1',
          vendor_name: d.vendor_name ?? 'Saveurs d’Afrique',
          customer_name: 'Awa Ndiaye',
          total_cad: d.total_cad ?? 42.5,
          picked_up_at: '2026-12-01T14:00:00Z',
          due_at: '2026-12-01T14:12:00Z',
          late_min: d.late_min,
          reminded: d.reminded ?? false,
          alerted: d.alerted ?? false,
          has_open_issue: d.has_open_issue ?? false,
        }));
      return { data: rows, error: null };
    },
    from: (table: string) => {
      if (table === 'platform_settings') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: settings ? { id: 1, ...settings } : { id: 1 }, error: null }) }) }) };
      }
      if (table !== 'order_deliveries') throw new Error(`unexpected table ${table}`);
      let stamp = '';
      let order = '';
      const q = {
        update: (patch: Record<string, unknown>) => ((stamp = Object.keys(patch)[0]), q),
        eq: (column: string, value: string) => (column === 'order_id' ? ((order = value), q) : q),
        is: () => q,
        select: async () => {
          const key = `${order}:${stamp}`;
          if (lost.has(key)) return { data: [], error: null };
          stamped.push(key);
          return { data: [{ order_id: order }], error: null };
        },
      };
      return q;
    },
  };
  // Touching either would be a cancellation: nothing here may.
  const cancellation = { bySystem: vi.fn(async () => true) };
  const mail = { send: async (m: { to: string; subject: string; text: string }) => void mails.push(m) };
  const config = { get: (key: string) => (key === 'STAFF_ALERT_EMAIL' ? (setup.staffEmail ?? 'ops@sougouba.ca') : undefined) };
  const notify = {
    courierDeliveryLate: async (orderId: string, courierId: string, lateMin: number) => void reminders.push({ orderId, courierId, lateMin }),
  };
  const service = new StalledOrdersService(db as unknown as Db, cancellation as never, mail as never, config as never, notify as never);
  for (const level of ['warn', 'error'] as const) {
    vi.spyOn((service as unknown as { logger: Record<string, () => void> }).logger, level).mockImplementation(() => undefined);
  }
  return { service, asked, stamped, mails, reminders, cancellation };
}

describe('a courier who has the order and does not arrive', () => {
  it('is reminded once the delivery is late by the first delay', async () => {
    // 12 minutes late: past the reminder (10), not yet the alert (20).
    const h = world({ deliveries: [{ order_id: 'a', late_min: 12 }] });
    expect(await h.service.sweepLateDeliveries()).toEqual({ reminded: 1, alerted: 0 });
    expect(h.reminders).toEqual([{ orderId: 'a', courierId: 'courier-1', lateMin: 12 }]);
    expect(h.stamped).toEqual(['a:delivery_late_reminded_at']);
    expect(h.mails).toEqual([]);
  });

  it('is then reported to the team, past the second delay — by email, naming the order, the courier and how late', async () => {
    const h = world({ deliveries: [{ order_id: 'a', late_min: 25, reminded: true, courier_name: 'Mohamed', total_cad: 42.5 }] });
    expect(await h.service.sweepLateDeliveries()).toEqual({ reminded: 0, alerted: 1 });
    expect(h.stamped).toEqual(['a:delivery_late_alerted_at']);
    expect(h.mails).toHaveLength(1);
    expect(h.mails[0].to).toBe('ops@sougouba.ca');
    expect(h.mails[0].subject).toMatch(/livraison en retard de 25 min/);
    expect(h.mails[0].text).toContain('livreur : Mohamed');
    expect(h.mails[0].text).toContain('en retard de 25 min');
    // And says what does not happen, so nobody waits for a timer to settle it.
    expect(h.mails[0].text).toContain('Rien n’est annulé automatiquement');
  });

  it('takes both steps at once for one found already past both — a server that was down does not skip the reminder', async () => {
    const h = world({ deliveries: [{ order_id: 'a', late_min: 45 }] });
    expect(await h.service.sweepLateDeliveries()).toEqual({ reminded: 1, alerted: 1 });
    expect(h.stamped).toEqual(['a:delivery_late_reminded_at', 'a:delivery_late_alerted_at']);
  });

  it('puts several late deliveries in one email', async () => {
    const h = world({ deliveries: [{ order_id: 'a', late_min: 30, reminded: true }, { order_id: 'b', late_min: 22, reminded: true, courier_name: 'Fatou' }] });
    expect(await h.service.sweepLateDeliveries()).toEqual({ reminded: 0, alerted: 2 });
    expect(h.mails).toHaveLength(1);
    expect(h.mails[0].subject).toBe('2 livraisons en retard');
    expect(h.mails[0].text).toContain('livreur : Fatou');
  });

  it('does each step once: a delivery already reminded and already reported is left alone', async () => {
    const h = world({ deliveries: [{ order_id: 'a', late_min: 50, reminded: true, alerted: true }] });
    expect(await h.service.sweepLateDeliveries()).toEqual({ reminded: 0, alerted: 0 });
    expect(h.stamped).toEqual([]);
    expect(h.reminders).toEqual([]);
    expect(h.mails).toEqual([]);
  });

  it('does nothing when another sweep took the step first', async () => {
    const h = world({ deliveries: [{ order_id: 'a', late_min: 45 }], lost: ['a:delivery_late_reminded_at', 'a:delivery_late_alerted_at'] });
    expect(await h.service.sweepLateDeliveries()).toEqual({ reminded: 0, alerted: 0 });
    expect(h.reminders).toEqual([]);
    expect(h.mails).toEqual([]);
  });

  it('is left to a person while an incident is open on the order: a courier waiting at a door is not late', async () => {
    const h = world({ deliveries: [{ order_id: 'a', late_min: 45, has_open_issue: true }, { order_id: 'b', late_min: 12 }] });
    expect(await h.service.sweepLateDeliveries()).toEqual({ reminded: 1, alerted: 0 });
    expect(h.reminders.map((r) => r.orderId)).toEqual(['b']);
    // Not stamped either: it is not counted as a late delivery on the courier's file.
    expect(h.stamped).toEqual(['b:delivery_late_reminded_at']);
  });

  it('never cancels or refunds anything, however late', async () => {
    const h = world({ deliveries: [{ order_id: 'a', late_min: 600 }] });
    await h.service.sweepLateDeliveries();
    expect(h.cancellation.bySystem).not.toHaveBeenCalled();
  });
});

describe('the two delays', () => {
  it('each switch its own step off at 0', async () => {
    const noReminder = world({ settings: { delivery_late_remind_min: 0, delivery_late_alert_min: 20 }, deliveries: [{ order_id: 'a', late_min: 45 }] });
    expect(await noReminder.service.sweepLateDeliveries()).toEqual({ reminded: 0, alerted: 1 });
    expect(noReminder.reminders).toEqual([]);

    const noAlert = world({ settings: { delivery_late_remind_min: 10, delivery_late_alert_min: 0 }, deliveries: [{ order_id: 'a', late_min: 45 }] });
    expect(await noAlert.service.sweepLateDeliveries()).toEqual({ reminded: 1, alerted: 0 });
    expect(noAlert.mails).toEqual([]);
  });

  it('both at 0 means the database is not even asked', async () => {
    const h = world({ settings: { delivery_late_remind_min: 0, delivery_late_alert_min: 0 }, deliveries: [{ order_id: 'a', late_min: 45 }] });
    expect(await h.service.sweepLateDeliveries()).toEqual({ reminded: 0, alerted: 0 });
    expect(h.asked).toEqual([]);
  });

  it('are read from the earlier of the two, and never further back than a day', async () => {
    const h = world({ settings: { delivery_late_remind_min: 15, delivery_late_alert_min: 40 } });
    await h.service.sweepLateDeliveries();
    expect(h.asked).toEqual([{ p_min_late_min: 15, p_max_late_min: 24 * 60 }]);

    // With the reminder off, the alert's delay is the earliest thing to look for.
    const alertOnly = world({ settings: { delivery_late_remind_min: 0, delivery_late_alert_min: 40 } });
    await alertOnly.service.sweepLateDeliveries();
    expect(alertOnly.asked[0]).toMatchObject({ p_min_late_min: 40 });
  });

  it('stand the sweep down on a database that does not have them yet', async () => {
    const h = world({ settings: null, deliveries: [{ order_id: 'a', late_min: 45 }] });
    expect(await h.service.sweepLateDeliveries()).toEqual({ reminded: 0, alerted: 0 });
    expect(h.asked).toEqual([]);
    await expect(h.service.listLateDeliveries()).resolves.toEqual({ remindAfterMin: 0, alertAfterMin: 0, deliveries: [] });
  });
});

describe('the sweep, on a timer', () => {
  it('never throws: a database that refuses is a pass that did nothing', async () => {
    const h = world({ rpcError: { code: '42883', message: 'function deliveries_running_late does not exist' } });
    await expect(h.service.sweepLateDeliveries()).resolves.toEqual({ reminded: 0, alerted: 0 });
  });

  it('still reports to the back office’s list when no address is set for the email', async () => {
    const h = world({ staffEmail: '', deliveries: [{ order_id: 'a', late_min: 25, reminded: true }] });
    // The stamp is set — the step happened — and no email goes nowhere.
    expect(await h.service.sweepLateDeliveries()).toEqual({ reminded: 0, alerted: 1 });
    expect(h.mails).toEqual([]);
  });
});

describe('what the back office lists', () => {
  it('is what is past the team’s delay, with no age limit, incidents included and marked', async () => {
    const h = world({ deliveries: [{ order_id: 'old', late_min: 3000, alerted: true }, { order_id: 'door', late_min: 30, has_open_issue: true }, { order_id: 'soon', late_min: 12 }] });
    const listed = await h.service.listLateDeliveries();
    expect(listed.remindAfterMin).toBe(10);
    expect(listed.alertAfterMin).toBe(20);
    expect(listed.deliveries.map((d) => [d.orderId, d.lateMin, d.hasOpenIssue])).toEqual([
      ['old', 3000, false],
      ['door', 30, true],
    ]);
    expect(h.asked).toEqual([{ p_min_late_min: 20, p_max_late_min: null }]);
    expect(listed.deliveries[0]).toMatchObject({ courierName: 'Mohamed', vendorName: 'Saveurs d’Afrique', totalCad: 42.5, dueAt: '2026-12-01T14:12:00Z' });
  });

  it('is what is past the reminder’s delay when the team’s step is off, and nothing when both are', async () => {
    const remindOnly = world({ settings: { delivery_late_remind_min: 10, delivery_late_alert_min: 0 }, deliveries: [{ order_id: 'a', late_min: 12 }] });
    expect((await remindOnly.service.listLateDeliveries()).deliveries.map((d) => d.orderId)).toEqual(['a']);

    const off = world({ settings: { delivery_late_remind_min: 0, delivery_late_alert_min: 0 }, deliveries: [{ order_id: 'a', late_min: 500 }] });
    expect((await off.service.listLateDeliveries()).deliveries).toEqual([]);
    // Still asked — for a lateness no delivery reaches, which leaves only what
    // a customer reported as not received (migration 0087, `courier-never-delivered.spec.ts`).
    expect(off.asked).toHaveLength(1);
    expect(Number(off.asked[0].p_min_late_min)).toBeGreaterThan(100_000);
  });
});

describe('the reminder a courier receives', () => {
  it('goes to the courier’s own phones, says how late, and opens the run', async () => {
    const send = vi.fn(async (_userIds: string[], _message: PushMessage) => undefined);
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { userId: 'courier-user-1' }, error: null }) }) }) }) };
    const notify = new NotifyService(db as unknown as Db, { send } as unknown as PushService);
    const ORDER = '11111111-1111-4111-8111-111111111111';
    await notify.courierDeliveryLate(ORDER, 'courier-1', 12);

    const [userIds, message] = send.mock.calls[0];
    expect(userIds).toEqual(['courier-user-1']);
    expect(message.content('fr')).toEqual({ title: 'Votre livraison est en retard', body: expect.stringContaining('12 min de retard') });
    expect(message.content('en')).toEqual({ title: 'Your delivery is running late', body: expect.stringContaining('12 min late') });
    expect(message.url).toBe(`/(courier)/delivery/${ORDER}`);
    // Part of the job: no switch turns it off.
    expect(message.category).toBeUndefined();
  });
});

describe('saving the two delays', () => {
  /** `SettingsService` over a settings row, with a database that accepts what it is given. */
  function settings(before: Record<string, unknown>) {
    const rpc = vi.fn(async (_name: string, args: { p_patch: Record<string, unknown> }) => ({ data: { id: 1, ...before, ...args.p_patch }, error: null }));
    const db = { rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 1, ...before }, error: null }) }) }) }) };
    return { service: new SettingsService(db as unknown as Db), rpc };
  }
  const row = { no_courier_alert_min: 15, no_courier_cancel_min: 60, shop_confirm_remind_min: 5, shop_confirm_cancel_min: 15, courier_late_remind_min: 10, courier_late_release_min: 20, delivery_late_remind_min: 10, delivery_late_alert_min: 20 };

  it('refuses a team alert that would not come after the courier’s reminder — whichever of the two is being changed', async () => {
    const both = settings(row);
    await expect(both.service.update('admin-1', { deliveryLateRemindMin: 30, deliveryLateAlertMin: 30 })).rejects.toBeInstanceOf(BadRequestException);
    // The reminder alone, raised past the alert already in force (20).
    await expect(settings(row).service.update('admin-1', { deliveryLateRemindMin: 25 })).rejects.toThrow('plus long que le délai de rappel');
    // The alert alone, brought under the reminder already in force (10).
    await expect(settings(row).service.update('admin-1', { deliveryLateAlertMin: 5 })).rejects.toBeInstanceOf(BadRequestException);
    expect(both.rpc).not.toHaveBeenCalled();
  });

  it('accepts either step switched off, and a pair in the right order', async () => {
    for (const patch of [{ deliveryLateRemindMin: 0, deliveryLateAlertMin: 5 }, { deliveryLateRemindMin: 30, deliveryLateAlertMin: 0 }, { deliveryLateRemindMin: 15, deliveryLateAlertMin: 45 }]) {
      const h = settings(row);
      await expect(h.service.update('admin-1', patch)).resolves.toBeTruthy();
      expect(h.rpc).toHaveBeenCalledTimes(1);
    }
  });

  it('are left alone by a save that names neither', async () => {
    const h = settings(row);
    await h.service.update('admin-1', { commissionRate: 0.12 });
    expect(h.rpc.mock.calls[0][1].p_patch).not.toHaveProperty('deliveryLateRemindMin');
  });
});
