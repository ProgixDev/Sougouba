import { BadGatewayException, BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { estimatedRoute, RouteCache, type DeliveryRoute } from './route.js';
import {
  cityKey,
  citiesLimitFor,
  isCityListed,
  isPostalCodeServed,
  PROVINCE_NAMES,
  provincesOfPostalCode,
  servedAreaEn,
  servedAreaFr,
  servedCitiesOf,
  servedProvincesOf,
  type ProvinceCode,
  type ServedCities,
} from './provinces.js';
import { both } from '../common/i18n/bilingual.js';

export interface LatLng {
  lat: number;
  lng: number;
}

interface MapboxForwardResponse {
  features: {
    geometry: { coordinates: [number, number] };
    /**
     * `name`: the feature's own name (a city, for `types=place`).
     * `context.place.name`: the city Mapbox puts an address in — « Montréal-Nord » for a borough.
     * `context.region.region_code`: the province, as Canada Post writes it (`QC`, `AB`).
     */
    properties?: {
      name?: string;
      context?: { place?: { name?: string }; region?: { region_code?: string } };
    };
  }[];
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
  /** City centres already looked up, by province and name; null for one Mapbox could not find. */
  private readonly cityCentres = new Map<string, LatLng | null>();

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
    return (await this.servedArea()).provinces;
  }

  /**
   * The provinces and, inside them, the cities a province is limited to
   * (migrations 0091, 0092). Québec whole when the row cannot be read.
   */
  async servedArea(): Promise<{ provinces: ProvinceCode[]; cities: ServedCities }> {
    try {
      const { data, error } = await this.db
        .from('platform_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;
      const row = data as { served_provinces?: unknown; served_cities?: unknown } | null;
      return { provinces: servedProvincesOf(row?.served_provinces), cities: servedCitiesOf(row?.served_cities) };
    } catch (error) {
      this.logger.warn(`Served area unreadable, Québec assumed: ${error instanceof Error ? error.message : String(error)}`);
      return { provinces: servedProvincesOf(null), cities: {} };
    }
  }

  /**
   * Refuses an address in a province Sougouba does not deliver to yet. Every
   * saved address — a customer's, a shop's, a courier's — is geocoded through
   * `coordinatesFor`, which calls this first, so no Mapbox request is spent on
   * an address that is going to be refused.
   */
  async assertServed(postalCode: string): Promise<void> {
    const { provinces, cities } = await this.servedArea();
    if (isPostalCodeServed(postalCode, provinces)) return;
    throw new BadRequestException(
      both(
        `Sougouba n’est pas encore disponible dans votre province. Nous livrons ${servedAreaFr(provinces, cities)}.`,
        `Sougouba is not available in your province yet. We deliver ${servedAreaEn(provinces, cities)}.`
      )
    );
  }

  /**
   * Refuses a geocoded address outside the cities its province is limited to
   * (migration 0092). Accepted when Mapbox's own city is on the list, or when
   * the city picked is and the address lies within `CITY_RADIUS_KM` of its
   * centre — Mapbox calls a borough such as Montréal-Nord its own city, and a
   * shopper there who picked « Montréal » is in Montréal.
   */
  private async assertCityServed(input: {
    postalCode: string;
    city: string;
    placeName: string | null;
    at: LatLng;
    token: string;
  }): Promise<void> {
    const province = provincesOfPostalCode(input.postalCode)[0];
    if (!province) return;
    const { provinces, cities } = await this.servedArea();
    const limit = citiesLimitFor(province, cities);
    if (!limit) return;
    if (isCityListed(input.placeName, limit)) return;
    if (isCityListed(input.city, limit)) {
      const centre = await this.cityCentre(input.city, province, input.token);
      // No centre found: the city is on the list and Mapbox placed the
      // address — refusing it would be the server's failure, not the shopper's.
      if (!centre || distanceKm(centre, input.at) <= CITY_RADIUS_KM) return;
    }
    throw new BadRequestException(
      both(
        `Sougouba n’est pas encore disponible dans votre ville. Nous livrons ${servedAreaFr(provinces, cities)}.`,
        `Sougouba is not available in your city yet. We deliver ${servedAreaEn(provinces, cities)}.`
      )
    );
  }

  /**
   * Real cities of a province whose name starts like `query`, from Mapbox —
   * what the back office offers when an administrator adds a city to a
   * province's list (migration 0092), so only a city that exists can go in,
   * spelled as Mapbox spells it. Empty without a token or when Mapbox fails.
   */
  async searchCities(province: ProvinceCode, query: string): Promise<string[]> {
    const q = query.trim();
    const token = this.config.get('MAPBOX_SECRET_TOKEN', { infer: true });
    if (!token || q.length < 2) return [];
    try {
      const url = new URL('https://api.mapbox.com/search/geocode/v6/forward');
      url.searchParams.set('q', q);
      url.searchParams.set('types', 'place');
      url.searchParams.set('country', 'ca');
      url.searchParams.set('autocomplete', 'true');
      url.searchParams.set('limit', '10');
      url.searchParams.set('access_token', token);
      const response = await fetch(url, { signal: AbortSignal.timeout(ROUTE_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as MapboxForwardResponse;
      const seen = new Set<string>();
      const names: string[] = [];
      for (const feature of data.features) {
        const name = feature.properties?.name?.trim();
        if (!name || feature.properties?.context?.region?.region_code !== province) continue;
        const key = cityKey(name);
        if (seen.has(key)) continue;
        seen.add(key);
        names.push(name);
      }
      return names.slice(0, 8);
    } catch (error) {
      this.logger.warn(`City search failed for ${q}: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  }

  /**
   * A province's city lists as the back office sends them, checked against
   * Mapbox before they are saved: every city must exist in its province, and
   * is written as Mapbox spells it (« montreal » → « Montréal ») — the name an
   * address's city is compared with. A city already on the saved list is kept
   * as it is, so a save does not ask Mapbox about cities it checked before.
   * Refused, naming them, when some cannot be found. Without a token, nothing
   * can be checked and the lists are kept as sent.
   */
  async officialCities(cities: ServedCities, saved: ServedCities): Promise<ServedCities> {
    if (!this.config.get('MAPBOX_SECRET_TOKEN', { infer: true })) return cities;
    const out: ServedCities = {};
    const unknown: string[] = [];
    for (const [code, list] of Object.entries(cities) as [ProvinceCode, string[]][]) {
      const kept: string[] = [];
      for (const city of list) {
        if (isCityListed(city, saved[code] ?? [])) {
          kept.push((saved[code] ?? []).find((s) => cityKey(s) === cityKey(city)) ?? city);
          continue;
        }
        const official = (await this.searchCities(code, city)).find((name) => cityKey(name) === cityKey(city));
        if (official) kept.push(official);
        else unknown.push(`${city} (${PROVINCE_NAMES[code].fr})`);
      }
      if (kept.length > 0) out[code] = servedCitiesOf({ [code]: kept })[code] ?? kept;
    }
    if (unknown.length > 0) {
      throw new BadRequestException(
        both(`Ville introuvable : ${unknown.join(', ')}. Choisissez une ville proposée dans la liste.`, `City not found: ${unknown.join(', ')}. Pick a city offered in the list.`)
      );
    }
    return out;
  }

  /** Where a city is, by name, for the radius check. Kept: cities do not move. */
  private async cityCentre(city: string, province: ProvinceCode, token: string): Promise<LatLng | null> {
    const key = `${province}:${cityKey(city)}`;
    if (this.cityCentres.has(key)) return this.cityCentres.get(key) ?? null;
    try {
      const url = new URL('https://api.mapbox.com/search/geocode/v6/forward');
      url.searchParams.set('q', `${city}, ${PROVINCE_NAMES[province].en}`);
      url.searchParams.set('types', 'place');
      url.searchParams.set('country', 'ca');
      url.searchParams.set('limit', '1');
      url.searchParams.set('access_token', token);
      const response = await fetch(url, { signal: AbortSignal.timeout(ROUTE_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as MapboxForwardResponse;
      const coordinates = data.features[0]?.geometry.coordinates;
      const centre = coordinates ? { lat: coordinates[1], lng: coordinates[0] } : null;
      this.cityCentres.set(key, centre);
      return centre;
    } catch (error) {
      this.logger.warn(`City centre not found for ${city}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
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
    await this.assertCityServed({
      postalCode,
      city,
      placeName: data.features[0]?.properties?.context?.place?.name ?? null,
      at: { lat, lng },
      token,
    });
    return { lat, lng };
  }
}

/** How far from the centre of the city picked an address may be, for a city that Mapbox names otherwise (a borough). */
export const CITY_RADIUS_KM = 30;

/** The straight line between two points, in kilometres. */
function distanceKm(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat));
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
