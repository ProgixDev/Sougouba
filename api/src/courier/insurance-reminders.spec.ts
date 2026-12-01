import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import type { NotifyService } from '../notifications/notify.service.js';
import { InsuranceRemindersService } from './insurance-reminders.service.js';

/** Noon in Montréal on a day of March 2027 — daytime, standard time. */
const march = (day: number, hour = 12) => new Date(`2027-03-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00-05:00`);

/** Approved, motorised couriers and their policies, as the pass reads them; what it writes, as it writes it. */
function world(rows: { courier_id: string; expiry: string; expiry_reminded_for?: string | null; expired_notified_for?: string | null; online?: boolean }[], failing = false) {
  const state = rows.map((r) => ({ expiry_reminded_for: null, expired_notified_for: null, online: false, ...r }));
  const from = (table: string) => {
    let patch: Record<string, unknown> | null = null;
    const q: any = {
      select: () => q,
      neq: () => q,
      update: (values: Record<string, unknown>) => ((patch = values), q),
      eq: (_column: string, value: unknown) => {
        if (!patch) return q;
        const row = state.find((r) => r.courier_id === value)!;
        if (table === 'couriers') row.online = Boolean(patch.is_online);
        else Object.assign(row, patch);
        return Promise.resolve({ data: null, error: null });
      },
      then: (resolve: (v: unknown) => void) =>
        resolve(
          failing
            ? { data: null, error: { code: '42703', message: 'column does not exist' } }
            : { data: state.map((r) => ({ ...r, couriers: { is_online: r.online } })), error: null }
        ),
    };
    return q;
  };
  const courierInsuranceExpiring = vi.fn(async () => undefined);
  const courierInsuranceExpired = vi.fn(async () => undefined);
  const service = new InsuranceRemindersService({ from } as unknown as Db, { courierInsuranceExpiring, courierInsuranceExpired } as unknown as NotifyService);
  vi.spyOn((service as unknown as { logger: { log: () => void; warn: () => void } }).logger, 'log').mockImplementation(() => undefined);
  vi.spyOn((service as unknown as { logger: { log: () => void; warn: () => void } }).logger, 'warn').mockImplementation(() => undefined);
  return { service, state, courierInsuranceExpiring, courierInsuranceExpired };
}

describe('telling a courier their insurance is running out', () => {
  it('says nothing while more than thirty days remain', async () => {
    const w = world([{ courier_id: 'c1', expiry: '06/2027' }]);
    await expect(w.service.sweep(march(10))).resolves.toEqual({ warned: 0, expired: 0 });
    expect(w.courierInsuranceExpiring).not.toHaveBeenCalled();
  });

  it('warns once inside the last thirty days, with the days left', async () => {
    const w = world([{ courier_id: 'c1', expiry: '03/2027' }]);
    await expect(w.service.sweep(march(10))).resolves.toEqual({ warned: 1, expired: 0 });
    expect(w.courierInsuranceExpiring).toHaveBeenCalledWith('c1', 21);
    // The next hour, the next day: already said.
    await w.service.sweep(march(11));
    await w.service.sweep(march(20));
    expect(w.courierInsuranceExpiring).toHaveBeenCalledTimes(1);
  });

  it('warns a last time inside the final week, and then no more', async () => {
    const w = world([{ courier_id: 'c1', expiry: '03/2027', expiry_reminded_for: '03/2027:30' }]);
    await w.service.sweep(march(27));
    expect(w.courierInsuranceExpiring).toHaveBeenCalledWith('c1', 4);
    await w.service.sweep(march(29));
    expect(w.courierInsuranceExpiring).toHaveBeenCalledTimes(1);
  });

  it('warns about a renewed policy again, a year on', async () => {
    const w = world([{ courier_id: 'c1', expiry: '03/2027', expiry_reminded_for: '03/2026:7', expired_notified_for: '03/2026' }]);
    await w.service.sweep(march(10));
    expect(w.courierInsuranceExpiring).toHaveBeenCalledTimes(1);
  });

  it('tells a courier once when it has run out, and takes them off shift', async () => {
    const w = world([{ courier_id: 'c1', expiry: '02/2027', online: true }]);
    await expect(w.service.sweep(march(1))).resolves.toEqual({ warned: 0, expired: 1 });
    expect(w.courierInsuranceExpired).toHaveBeenCalledWith('c1');
    expect(w.state[0]).toMatchObject({ online: false, expired_notified_for: '02/2027' });
    await w.service.sweep(march(2));
    expect(w.courierInsuranceExpired).toHaveBeenCalledTimes(1);
    expect(w.courierInsuranceExpiring).not.toHaveBeenCalled();
  });

  it('takes an expired courier off shift again without telling them twice', async () => {
    const w = world([{ courier_id: 'c1', expiry: '02/2027', expired_notified_for: '02/2027', online: true }]);
    await w.service.sweep(march(5));
    expect(w.state[0].online).toBe(false);
    expect(w.courierInsuranceExpired).not.toHaveBeenCalled();
  });

  it('writes to nobody at night, Montréal’s', async () => {
    const w = world([{ courier_id: 'c1', expiry: '03/2027' }]);
    await expect(w.service.sweep(march(10, 3))).resolves.toEqual({ warned: 0, expired: 0 });
    await expect(w.service.sweep(march(10, 21))).resolves.toEqual({ warned: 0, expired: 0 });
    expect(w.courierInsuranceExpiring).not.toHaveBeenCalled();
    expect(InsuranceRemindersService.isDaytime(march(10, 8))).toBe(true);
  });

  it('does nothing, quietly, against a database that does not have the columns yet', async () => {
    const w = world([{ courier_id: 'c1', expiry: '03/2027' }], true);
    await expect(w.service.sweep(march(10))).resolves.toEqual({ warned: 0, expired: 0 });
  });
});
