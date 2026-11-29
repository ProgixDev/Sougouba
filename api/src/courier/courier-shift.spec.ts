import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import type { GeoService } from '../geo/geo.service.js';
import { CouriersService } from './couriers.service.js';

/**
 * A database with one approved courier, the platform's setting, and whatever
 * was last written down about the courier's Stripe account.
 */
function harness(setup: { required?: boolean; payout?: string | null; courierStatus?: string; hasSetting?: boolean }) {
  const updates: Record<string, unknown>[] = [];
  const from = (table: string) => {
    let patch: Record<string, unknown> | null = null;
    const q = {
      select: () => q,
      update: (values: Record<string, unknown>) => ((patch = values), q),
      eq: () => {
        if (!patch) return q;
        updates.push({ table, ...patch });
        return Promise.resolve({ data: null, error: null });
      },
      single: () => Promise.resolve({ data: { status: setup.courierStatus ?? 'approved' }, error: null }),
      maybeSingle: () => {
        if (table === 'couriers') return Promise.resolve({ data: { id: 'courier-1' }, error: null });
        if (table === 'platform_settings') {
          // A database older than the rule has the row without the column.
          const row = setup.hasSetting === false ? { id: 1 } : { id: 1, payout_account_required: setup.required ?? false };
          return Promise.resolve({ data: row, error: null });
        }
        if (table === 'courier_payouts') {
          return Promise.resolve({ data: setup.payout == null ? null : { status: setup.payout }, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
    };
    return q;
  };
  const service = new CouriersService({ from } as unknown as Db, {} as GeoService);
  // What going on shift answers with is another read, and not what is under test.
  vi.spyOn(service as unknown as { byId: (id: string) => Promise<unknown> }, 'byId').mockResolvedValue({ id: 'courier-1' });
  return { service, updates };
}

const goOnline = { isOnline: true, lat: 45.5, lng: -73.6 };

describe('a courier going on shift, while a payout account is required', () => {
  it('is refused without an account Stripe will pay into — with a status of its own', async () => {
    for (const payout of [null, 'onboarding', 'review', 'not_started']) {
      const h = harness({ required: true, payout });
      const refusal = await h.service.setShift('user-1', goOnline).catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(HttpException);
      // 428, not the 409 of a pending or suspended file: the app opens Stripe's form on this one.
      expect((refusal as HttpException).getStatus()).toBe(428);
      expect(h.updates).toEqual([]);
    }
  });

  it('goes through once the account is active', async () => {
    const h = harness({ required: true, payout: 'active' });
    await expect(h.service.setShift('user-1', goOnline)).resolves.toEqual({ id: 'courier-1' });
    expect(h.updates[0]).toMatchObject({ table: 'couriers', is_online: true });
  });

  it('never stops a courier from going off shift', async () => {
    const h = harness({ required: true, payout: null });
    await expect(h.service.setShift('user-1', { isOnline: false })).resolves.toEqual({ id: 'courier-1' });
    expect(h.updates[0]).toMatchObject({ is_online: false });
  });
});

describe('a courier going on shift, while it is not', () => {
  it('needs no payout account', async () => {
    const h = harness({ required: false, payout: null });
    await expect(h.service.setShift('user-1', goOnline)).resolves.toEqual({ id: 'courier-1' });
  });

  it('needs none against a database that does not have the rule yet', async () => {
    const h = harness({ hasSetting: false, payout: null });
    await expect(h.service.setShift('user-1', goOnline)).resolves.toEqual({ id: 'courier-1' });
  });

  it('still refuses a file that is not approved, as before', async () => {
    const h = harness({ required: false, courierStatus: 'pending' });
    const refusal = await h.service.setShift('user-1', goOnline).catch((error: unknown) => error);
    expect((refusal as HttpException).getStatus()).toBe(409);
  });
});
