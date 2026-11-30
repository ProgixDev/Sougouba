import { describe, expect, it } from 'vitest';

import { priceOrder } from '../orders/pricing.js';
import { DISTANCE_TTL_MS, DURATION_TTL_MS, estimatedRoute, ROAD_FACTOR, RouteCache, straightLineKm } from './route.js';

// A shop in Montréal and an address in Montréal-Nord, a few kilometres apart in
// a straight line — and farther by road.
const SHOP = { lat: 45.5486, lng: -73.6189 };
const HOME = { lat: 45.6005, lng: -73.6312 };

describe('estimatedRoute — the fallback when Mapbox does not answer', () => {
  it('lengthens the straight line to a typical road, never the straight line itself', () => {
    const route = estimatedRoute(SHOP, HOME);
    expect(route.source).toBe('estimate');
    expect(route.distanceKm).toBeCloseTo(straightLineKm(SHOP, HOME) * ROAD_FACTOR, 1);
    expect(route.distanceKm).toBeGreaterThan(straightLineKm(SHOP, HOME));
    expect(route.durationMin).toBeGreaterThan(0);
  });
});

describe('RouteCache', () => {
  const key = RouteCache.key(SHOP, HOME);

  it('answers nothing until Mapbox has, then the same route', () => {
    const cache = new RouteCache();
    expect(cache.fresh(key, 0)).toBeNull();
    cache.store(key, { distanceKm: 13.1, durationMin: 21 }, 0);
    expect(cache.fresh(key, 60_000)).toEqual({ distanceKm: 13.1, durationMin: 21, source: 'mapbox' });
  });

  it('asks again once the time is stale, but keeps the distance — the fee must not move with traffic', () => {
    const cache = new RouteCache();
    cache.store(key, { distanceKm: 13.1, durationMin: 21 }, 0);
    const later = DURATION_TTL_MS + 1;
    expect(cache.fresh(key, later)).toBeNull();
    // Traffic sent Mapbox another way: a new time, the same kilometres.
    expect(cache.store(key, { distanceKm: 12.2, durationMin: 34 }, later)).toEqual({
      distanceKm: 13.1,
      durationMin: 34,
      source: 'mapbox',
    });
  });

  it('takes a new distance once the old one is a week old', () => {
    const cache = new RouteCache();
    cache.store(key, { distanceKm: 13.1, durationMin: 21 }, 0);
    expect(cache.store(key, { distanceKm: 12.8, durationMin: 20 }, DISTANCE_TTL_MS + 1).distanceKm).toBe(12.8);
  });

  it('forgets the oldest pair past its size', () => {
    const cache = new RouteCache(2);
    cache.store('a', { distanceKm: 1, durationMin: 1 }, 0);
    cache.store('b', { distanceKm: 2, durationMin: 2 }, 0);
    cache.store('c', { distanceKm: 3, durationMin: 3 }, 0);
    expect(cache.fresh('a', 1)).toBeNull();
    expect(cache.fresh('c', 1)?.distanceKm).toBe(3);
  });
});

describe('priceOrder on a road route', () => {
  const items = [{ productId: 'p', name: 'Riz', qty: 1, unitPriceCad: 20 }];

  it('draws the fee on the road kilometres, not the straight line', () => {
    const straight = priceOrder({ items, vendorLocation: SHOP, deliveryLocation: HOME, requestedPoints: 0, availablePoints: 0 });
    const road = priceOrder({
      items,
      vendorLocation: SHOP,
      deliveryLocation: HOME,
      deliveryRoute: { distanceKm: 13.1, durationMin: 21 },
      requestedPoints: 0,
      availablePoints: 0,
    });
    expect(straight.distanceKm).toBeLessThan(12);
    expect(straight.deliveryFeeCad).toBeLessThan(road.deliveryFeeCad);
    expect(road.distanceKm).toBe(13.1);
    expect(road.durationMin).toBe(21);
    expect(road.deliveryFeeCad).toBe(8.99);
  });
});
