import { BadGatewayException, BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { estimatedRoute, RouteCache, type DeliveryRoute } from './route.js';
import { isPostalCodeServed, servedAreaEn, servedAreaFr, servedProvincesOf, type ProvinceCode } from './provinces.js';
import { both } from '../common/i18n/bilingual.js';

export interface LatLng {
  lat: number;
  lng: number;
}

interface MapboxForwardResponse {
  features: { geometry: { coordinates: [number, number] } }[];
}

interface MapboxDirectionsResponse {
  code: string;
  routes?: { distance: number; duration: number }[];
}

interface MapboxMatrixResponse {
  code: string;
  /** Metres, `[source][destination]`; null where no road joins the two. */
  distances?: (number | null)[][];
  /** Seconds, same shape. */
  durations?: (number | null)[][];
}

/** A road leg: its kilometres and its minutes of driving. */
export interface RoadLeg {
  distanceKm: number;
  durationMin: number;
}

/** Past this, the checkout is not kept waiting on Mapbox: the fallback answers. */
const ROUTE_TIMEOUT_MS = 4000;

/** Mapbox's matrix takes 25 points for the driving profile: 24 starting points and where they are going. */
const MATRIX_MAX_ORIGINS = 24;

/**
 * Real geocoding, replacing `lib/postalGeo.ts`'s offline FSA-centroid
 * approximation in the mobile app. Same Mapbox account the app already uses
 * for map *rendering* — geocoding is a different, previously-unused
 * capability of the same account, and needs the account's **secret** token
 * (`sk.…`), not the public one (`pk.…`) the client bundle carries. See
 * `lib/mapbox.ts` in the mobile repo for that public/secret split.
 */
@Injectable()
export class GeoService {
  private readonly logger = new Logger(GeoService.name);
  private readonly routes = new RouteCache();

  constructor(
    private readonly config: ConfigService<Env, true>,
    @Inject(DB) private readonly db: Db
  ) {}

  /**
   * The provinces where an address is accepted, as the back office set them
   * (migration 0091). Québec when the row or the column cannot be read: an
   * address refused for a settings hiccup is worse than one judged on the
   * launch rule.
   */
  async servedProvinces(): Promise<ProvinceCode[]> {
    try {
      const { data, error } = await this.db.from('platform_settings').select('served_provinces').eq('id', 1).maybeSingle();
      if (error) throw error;
      return servedProvincesOf((data as { served_provinces?: unknown } | null)?.served_provinces);
    } catch (error) {
      this.logger.warn(`Served provinces unreadable, Québec assumed: ${error instanceof Error ? error.message : String(error)}`);
      return servedProvincesOf(null);
    }
  }

  /**
   * Refuses an address where Sougouba does not deliver yet. Every saved
   * address — a customer's, a shop's, a courier's — is geocoded through
   * `coordinatesFor`, which calls this first, so no Mapbox request is spent on
   * an address that is going to be refused.
   */
  async assertServed(postalCode: string): Promise<void> {
    const served = await this.servedProvinces();
    if (isPostalCodeServed(postalCode, served)) return;
    throw new BadRequestException(
      both(
        `Sougouba n’est pas encore disponible dans votre province. Nous livrons ${servedAreaFr(served)}.`,
        `Sougouba is not available in your province yet. We deliver ${servedAreaEn(served)}.`
      )
    );
  }

  /**
   * The road route from the shop to the shopper — kilometres and minutes —
   * from Mapbox's driving directions, with traffic.
   *
   * It replaces the straight line the fee and the courier's pay were worked out
   * on, which on the island of Montréal is a third shorter than the road and
   * says nothing of the time. Never throws: without a token, or when Mapbox
   * fails or is slow, the straight line lengthened to a typical road
   * (`estimatedRoute`) answers instead, so an order is never refused for it.
   */
  async routeBetween(from: LatLng, to: LatLng): Promise<DeliveryRoute> {
    const key = RouteCache.key(from, to);
    const cached = this.routes.fresh(key);
    if (cached) return cached;

    const token = this.config.get('MAPBOX_SECRET_TOKEN', { infer: true });
    if (!token) {
      this.logger.warn('Delivery route estimated: MAPBOX_SECRET_TOKEN is unset.');
      return estimatedRoute(from, to);
    }

    // `{lng},{lat};{lng},{lat}` — Mapbox's order, the opposite of ours.
    const coordinates = `${from.lng},${from.lat};${to.lng},${to.lat}`;
    const url = new URL(`https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${coordinates}`);
    url.searchParams.set('overview', 'false');
    url.searchParams.set('alternatives', 'false');
    url.searchParams.set('access_token', token);

    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(ROUTE_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as MapboxDirectionsResponse;
      const route = data.routes?.[0];
      if (data.code !== 'Ok' || !route) throw new Error(`no route (${data.code})`);
      return this.routes.store(key, {
        distanceKm: Math.round(route.distance / 10) / 100,
        durationMin: Math.max(1, Math.round(route.duration / 60)),
      });
    } catch (error) {
      // Never the token: the URL carries it, so only the reason is logged.
      this.logger.warn(`Delivery route estimated, Mapbox did not answer: ${error instanceof Error ? error.message : String(error)}`);
      return estimatedRoute(from, to);
    }
  }

  /**
   * The road from each of several points to one — the couriers to a shop — in
   * one request (Mapbox's matrix, driving). One answer per starting point, in
   * the order given; null for a point no road joins to the destination.
   *
   * Null altogether without a token, or when Mapbox fails or is slow: the
   * caller then keeps the straight line it already has. Nothing is cached —
   * couriers move.
   */
  async roadLegsTo(to: LatLng, from: LatLng[]): Promise<(RoadLeg | null)[] | null> {
    if (from.length === 0) return [];
    const token = this.config.get('MAPBOX_SECRET_TOKEN', { infer: true });
    if (!token || from.length > MATRIX_MAX_ORIGINS) return null;

    // `{lng},{lat}` — Mapbox's order. The destination goes last.
    const coordinates = [...from, to].map((p) => `${p.lng},${p.lat}`).join(';');
    const url = new URL(`https://api.mapbox.com/directions-matrix/v1/mapbox/driving/${coordinates}`);
    url.searchParams.set('sources', from.map((_, i) => i).join(';'));
    // Mapbox refuses a matrix of a single element ("minimum number of matrix
    // elements is 2", HTTP 422) — which is what one courier and one shop make.
    // A lone courier is therefore asked about with their own position as a
    // second destination, and the shop's column is the second one.
    const alone = from.length === 1;
    url.searchParams.set('destinations', alone ? `0;${from.length}` : String(from.length));
    const shopColumn = alone ? 1 : 0;
    url.searchParams.set('annotations', 'distance,duration');
    url.searchParams.set('access_token', token);

    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(ROUTE_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as MapboxMatrixResponse;
      if (data.code !== 'Ok' || !data.distances || data.distances.length !== from.length) throw new Error(`no matrix (${data.code})`);
      return data.distances.map((row, i) => {
        const metres = row?.[shopColumn];
        const seconds = data.durations?.[i]?.[shopColumn];
        if (metres == null || !Number.isFinite(metres)) return null;
        return {
          distanceKm: Math.round(metres / 10) / 100,
          durationMin: seconds == null ? 0 : Math.max(1, Math.round(seconds / 60)),
        };
      });
    } catch (error) {
      // Never the token: the URL carries it, so only the reason is logged.
      this.logger.warn(`Road distances not available, Mapbox did not answer: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  async coordinatesFor(postalCode: string, city: string): Promise<LatLng> {
    await this.assertServed(postalCode);
    const token = this.config.get('MAPBOX_SECRET_TOKEN', { infer: true });
    if (!token) {
      throw new ServiceUnavailableException(
        both(
          'Le géocodage n’est pas configuré — MAPBOX_SECRET_TOKEN est absent (voir docs/BACKEND-BUILD-PHASES.md, phase 1).',
          'Geocoding is not configured — MAPBOX_SECRET_TOKEN is unset (see docs/BACKEND-BUILD-PHASES.md, Phase 1).'
        )
      );
    }

    const url = new URL('https://api.mapbox.com/search/geocode/v6/forward');
    url.searchParams.set('postcode', postalCode);
    url.searchParams.set('place', city);
    url.searchParams.set('country', 'ca');
    url.searchParams.set('limit', '1');
    url.searchParams.set('access_token', token);

    const response = await fetch(url);
    if (!response.ok) {
      throw new BadGatewayException(both(`Le service de géocodage a répondu ${response.status}`, `Geocoding provider returned ${response.status}`));
    }

    const data = (await response.json()) as MapboxForwardResponse;
    const coordinates = data.features[0]?.geometry.coordinates;
    if (!coordinates) {
      throw new BadGatewayException(both(
        'Aucune adresse trouvée pour ce code postal et cette ville',
        'Geocoding provider returned no match for that postal code and city'
      ));
    }

    // GeoJSON order is [lng, lat] — the one place in this codebase that
    // ordering is easy to get backwards, so it's confined to this line.
    const [lng, lat] = coordinates;
    return { lat, lng };
  }
}
