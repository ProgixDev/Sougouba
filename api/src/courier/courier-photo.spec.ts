import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import type { Db } from '../db/client.js';
import type { GeoService } from '../geo/geo.service.js';
import { CouriersService } from './couriers.service.js';
import { applyCourierSchema } from './dto/courier.dto.js';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const COURIER = '33333333-3333-4333-8333-333333333333';
const MINE = `avatars/${USER}/face.jpg`;

const BIKE = { fullName: 'Awa Diallo', phone: '514 555 0147', city: 'Montréal', postalCode: 'H2T 3B2', vehicle: 'bike' };

/**
 * A database holding one courier file for the account (none with
 * `noFile`), that records every write as `[table, values]` and every RPC name.
 */
function fakeDb(opts: { noFile?: boolean } = {}) {
  const writes: [string, Record<string, unknown>][] = [];
  const rpcs: string[] = [];
  let created = false;
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      update: (values: Record<string, unknown>) => {
        writes.push([table, values]);
        return query;
      },
      maybeSingle: () =>
        Promise.resolve({
          data: table === 'couriers' && (!opts.noFile || created) ? { id: COURIER, rating: '0', user_id: USER } : null,
          error: null,
        }),
    };
    return query;
  };
  const rpc = (name: string) => {
    rpcs.push(name);
    created = true;
    return Promise.resolve({ data: COURIER, error: null });
  };
  const db = { from, rpc } as unknown as Db;
  const geo = { coordinatesFor: () => Promise.resolve({ lat: 45.52, lng: -73.6 }) } as unknown as GeoService;
  return { service: new CouriersService(db, geo), writes, rpcs };
}

describe("a courier's portrait", () => {
  it('is saved on the courier file and on the account — one photo, both places it is read from', async () => {
    const { service, writes } = fakeDb();
    await service.update(USER, { photoUrl: MINE });
    expect(writes).toEqual([
      ['couriers', { photo_url: MINE }],
      ['profiles', expect.objectContaining({ avatar_url: MINE })],
    ]);
  });

  it("refuses someone else's photo, another bucket, a full URL and a path that climbs out", async () => {
    for (const photoUrl of [
      `avatars/${OTHER}/them.jpg`,
      `courier-documents/${USER}/x.jpg`,
      'https://example.com/me.jpg',
      `avatars/${USER}/../${OTHER}/x.jpg`,
    ]) {
      const { service, writes } = fakeDb();
      await expect(service.update(USER, { photoUrl })).rejects.toBeInstanceOf(BadRequestException);
      expect(writes).toHaveLength(0);
    }
  });

  it('is removed from both places when sent an empty string', async () => {
    const { service, writes } = fakeDb();
    await service.update(USER, { photoUrl: '' });
    expect(writes).toEqual([
      ['couriers', { photo_url: null }],
      ['profiles', expect.objectContaining({ avatar_url: null })],
    ]);
  });

  it('is left alone when only the phone changes', async () => {
    const { service, writes } = fakeDb();
    await service.update(USER, { phone: '514 555 0199' });
    expect(writes).toEqual([['couriers', { phone: '514 555 0199' }]]);
  });

  it('travels with the application, and is written once the file exists', async () => {
    const { service, writes, rpcs } = fakeDb({ noFile: true });
    await service.apply(USER, applyCourierSchema.parse({ ...BIKE, photoUrl: MINE }));
    expect(rpcs).toEqual(['courier_apply']);
    expect(writes.map(([table]) => table)).toEqual(['couriers', 'profiles']);
  });

  it("stops an application carrying someone else's photo before any file is created", async () => {
    const { service, writes, rpcs } = fakeDb({ noFile: true });
    await expect(
      service.apply(USER, applyCourierSchema.parse({ ...BIKE, photoUrl: `avatars/${OTHER}/them.jpg` }))
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(rpcs).toHaveLength(0);
    expect(writes).toHaveLength(0);
  });

  it('is not required: an application without one is still accepted', async () => {
    const { service, writes, rpcs } = fakeDb({ noFile: true });
    await service.apply(USER, applyCourierSchema.parse(BIKE));
    expect(rpcs).toEqual(['courier_apply']);
    expect(writes).toHaveLength(0);
  });
});
