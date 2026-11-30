import type { LatLng } from './geo.service.js';

/**
 * A delivery's route from the shop to the shopper: kilometres by road and
 * minutes of driving — what the fee and the courier's pay are worked out on.
 */
export interface DeliveryRoute {
  distanceKm: number;
  durationMin: number;
  /** `mapbox`: the road network, with traffic. `estimate`: Mapbox did not answer — see `estimatedRoute`. */
  source: 'mapbox' | 'estimate';
}

/**
 * How much longer the road is than the straight line on the island of
 * Montréal, roughly: rivers, bridges, one-way streets and highways.
 */
export const ROAD_FACTOR = 1.35;
/** An average city driving speed, for the fallback's minutes. */
const FALLBACK_KMH = 25;

/**
 * The route when Mapbox cannot be asked: the straight line, lengthened to what
 * the road usually is. Only a fallback — an order is never refused because the
 * routing service is slow, but it is never the first answer either.
 */
export function estimatedRoute(from: LatLng, to: LatLng): DeliveryRoute {
  const distanceKm = round2(straightLineKm(from, to) * ROAD_FACTOR);
  return { distanceKm, durationMin: Math.max(1, Math.ceil((distanceKm / FALLBACK_KMH) * 60)), source: 'estimate' };
}

/** Great-circle distance in kilometres — for the fallback only. */
export function straightLineKm(from: LatLng, to: LatLng): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(to.lat - from.lat);
  const dLng = rad(to.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** How long a road distance is kept: a week, so one address pays the same fee from one visit to the next. */
export const DISTANCE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** How long a travel time is kept: traffic moves, so a quarter of an hour. */
export const DURATION_TTL_MS = 15 * 60 * 1000;

interface CachedRoute {
  distanceKm: number;
  distanceAt: number;
  durationMin: number;
  durationAt: number;
}

/**
 * Routes already asked for, by shop and address.
 *
 * The distance and the time age differently. The distance decides the fee, and
 * must not move between two visits because traffic sent Mapbox down another
 * street — so it is kept a week. The time is kept fifteen minutes, so it
 * follows the traffic. Per server process: a restart asks again, and the
 * PaymentIntent carries the route it was priced on, so a payment is never
 * re-priced on a different one (`OrdersService.write`).
 */
export class RouteCache {
  private readonly entries = new Map<string, CachedRoute>();

  constructor(private readonly maxEntries = 2000) {}

  static key(from: LatLng, to: LatLng): string {
    // Five decimals: about a metre. The same shop and the same saved address
    // always land on the same key.
    const f = (n: number) => n.toFixed(5);
    return `${f(from.lat)},${f(from.lng)}>${f(to.lat)},${f(to.lng)}`;
  }

  /** The cached route if both its parts are still fresh; otherwise null — ask Mapbox. */
  fresh(key: string, now = Date.now()): DeliveryRoute | null {
    const entry = this.entries.get(key);
    if (!entry || now - entry.durationAt > DURATION_TTL_MS || now - entry.distanceAt > DISTANCE_TTL_MS) return null;
    return { distanceKm: entry.distanceKm, durationMin: entry.durationMin, source: 'mapbox' };
  }

  /**
   * Records Mapbox's answer and returns the route to use: its time, and the
   * distance already known for this pair while that is less than a week old.
   */
  store(key: string, answer: { distanceKm: number; durationMin: number }, now = Date.now()): DeliveryRoute {
    const previous = this.entries.get(key);
    const keepDistance = previous && now - previous.distanceAt <= DISTANCE_TTL_MS;
    const entry: CachedRoute = {
      distanceKm: keepDistance ? previous.distanceKm : answer.distanceKm,
      distanceAt: keepDistance ? previous.distanceAt : now,
      durationMin: answer.durationMin,
      durationAt: now,
    };
    this.entries.delete(key);
    this.entries.set(key, entry);
    // Oldest first out: a Map iterates in insertion order.
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    return { distanceKm: entry.distanceKm, durationMin: entry.durationMin, source: 'mapbox' };
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
