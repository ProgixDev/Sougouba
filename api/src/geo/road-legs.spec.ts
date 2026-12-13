import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import { GeoService } from './geo.service.js';

/**
 * The road from several couriers to one shop, in one request to Mapbox's
 * matrix — what the dispatcher ranks the nearest few on.
 */
const SHOP = { lat: 45.5, lng: -73.57 };
const COURIERS = [
  { lat: 45.53, lng: -73.55 },
  { lat: 45.49, lng: -73.58 },
];

function service(token: string | null = 'sk.test') {
  // No database: the matrix never reads the served provinces.
  return new GeoService({ get: () => token } as unknown as ConfigService<Env, true>, {} as Db);
}

function mapboxAnswers(body: unknown, ok = true) {
  const fetchMock = vi.fn(async (_url: URL | string) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('roadLegsTo', () => {
  it('asks for every courier as a source and the shop as the one destination', async () => {
    const fetchMock = mapboxAnswers({ code: 'Ok', distances: [[6400], [1900]], durations: [[840], [300]] });
    await service().roadLegsTo(SHOP, COURIERS);

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    // `{lng},{lat}`, the couriers in order, the shop last.
    expect(decodeURIComponent(url.pathname)).toBe('/directions-matrix/v1/mapbox/driving/-73.55,45.53;-73.58,45.49;-73.57,45.5');
    expect(url.searchParams.get('sources')).toBe('0;1');
    expect(url.searchParams.get('destinations')).toBe('2');
    expect(url.searchParams.get('annotations')).toBe('distance,duration');
  });

  it('answers in kilometres and minutes, one leg per courier, in order', async () => {
    mapboxAnswers({ code: 'Ok', distances: [[6400], [1904]], durations: [[840], [290]] });
    await expect(service().roadLegsTo(SHOP, COURIERS)).resolves.toEqual([
      { distanceKm: 6.4, durationMin: 14 },
      { distanceKm: 1.9, durationMin: 5 },
    ]);
  });

  it('asks about a lone courier with a second destination — Mapbox refuses a matrix of one element', async () => {
    // Found with a real request on 2026-12-01: one source and one destination is answered HTTP 422.
    const fetchMock = mapboxAnswers({ code: 'Ok', distances: [[0, 3145.3]], durations: [[0, 701]] });
    await expect(service().roadLegsTo(SHOP, [COURIERS[0]])).resolves.toEqual([{ distanceKm: 3.15, durationMin: 12 }]);

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(decodeURIComponent(url.pathname)).toBe('/directions-matrix/v1/mapbox/driving/-73.55,45.53;-73.57,45.5');
    expect(url.searchParams.get('sources')).toBe('0');
    // The courier's own position, then the shop: two elements, the shop's the second.
    expect(url.searchParams.get('destinations')).toBe('0;1');
  });

  it('gives null for a courier no road joins to the shop', async () => {
    mapboxAnswers({ code: 'Ok', distances: [[null], [1900]], durations: [[null], [300]] });
    await expect(service().roadLegsTo(SHOP, COURIERS)).resolves.toEqual([null, { distanceKm: 1.9, durationMin: 5 }]);
  });

  it('gives null altogether when Mapbox fails, so the straight line stands', async () => {
    mapboxAnswers({}, false);
    await expect(service().roadLegsTo(SHOP, COURIERS)).resolves.toBeNull();
    mapboxAnswers({ code: 'NoRoute' });
    await expect(service().roadLegsTo(SHOP, COURIERS)).resolves.toBeNull();
  });

  it('asks nothing without a token, or with nobody to ask about', async () => {
    const fetchMock = mapboxAnswers({ code: 'Ok', distances: [], durations: [] });
    await expect(service(null).roadLegsTo(SHOP, COURIERS)).resolves.toBeNull();
    await expect(service().roadLegsTo(SHOP, [])).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
