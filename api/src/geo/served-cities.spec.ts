import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import { GeoService } from './geo.service.js';
import { isCityListed, servedAreaEn, servedAreaFr, servedCitiesOf } from './provinces.js';

/**
 * Cities inside a province (migration 0092): a province limited to a list,
 * checked when the address is geocoded.
 */
const MONTREAL = { lat: 45.5089, lng: -73.5617 };
const MONTREAL_NORD = { lat: 45.5939, lng: -73.6324 };
const TORONTO = { lat: 43.6532, lng: -79.3832 };

function service(settings: { served_provinces: string[]; served_cities: unknown }) {
  const db = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: settings, error: null }) }) }) }),
  } as unknown as Db;
  return new GeoService({ get: () => 'sk.test' } as unknown as ConfigService<Env, true>, db);
}

/** Mapbox: the address answers with its place and point; a `types=place` lookup answers with the city centre. */
function mapbox(address: { place: string; at: { lat: number; lng: number } }, centres: Record<string, { lat: number; lng: number }> = {}) {
  const fetchMock = vi.fn(async (input: URL | string) => {
    const url = new URL(String(input));
    if (url.searchParams.get('types') === 'place') {
      const name = (url.searchParams.get('q') ?? '').split(',')[0];
      const centre = centres[name];
      return { ok: true, status: 200, json: async () => ({ features: centre ? [{ geometry: { coordinates: [centre.lng, centre.lat] } }] : [] }) } as Response;
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        features: [{ geometry: { coordinates: [address.at.lng, address.at.lat] }, properties: { context: { place: { name: address.place } } } }],
      }),
    } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('a province limited to some cities', () => {
  const limited = { served_provinces: ['QC'], served_cities: { QC: ['Montréal', 'Laval'] } };

  it('accepts an address Mapbox places in a listed city', async () => {
    mapbox({ place: 'Laval', at: { lat: 45.57, lng: -73.75 } });
    await expect(service(limited).coordinatesFor('H7S 1Y7', 'Laval')).resolves.toEqual({ lat: 45.57, lng: -73.75 });
  });

  it('accepts a borough Mapbox names otherwise, near the city picked', async () => {
    // Mapbox calls Montréal-Nord its own place; the shopper picked « Montréal ».
    mapbox({ place: 'Montréal-Nord', at: MONTREAL_NORD }, { Montréal: MONTREAL });
    await expect(service(limited).coordinatesFor('H1G 2S4', 'Montréal')).resolves.toEqual(MONTREAL_NORD);
  });

  it('refuses an address far from the city picked, naming where Sougouba delivers', async () => {
    mapbox({ place: 'Toronto', at: TORONTO }, { Montréal: MONTREAL });
    // A Québec postal code typed by mistake with a Toronto street: the place decides.
    const refused = service(limited).coordinatesFor('H2S 3K9', 'Montréal');
    await expect(refused).rejects.toBeInstanceOf(BadRequestException);
    mapbox({ place: 'Toronto', at: TORONTO }, { Montréal: MONTREAL });
    await expect(service(limited).coordinatesFor('H2S 3K9', 'Montréal')).rejects.toThrow('à Montréal et Laval (Québec)');
  });

  it('refuses a city that is not on the list', async () => {
    mapbox({ place: 'Sherbrooke', at: { lat: 45.4, lng: -71.89 } });
    await expect(service(limited).coordinatesFor('J1H 1A1', 'Sherbrooke')).rejects.toThrow('votre ville');
  });

  it('accepts anywhere in a province with no list', async () => {
    mapbox({ place: 'Sherbrooke', at: { lat: 45.4, lng: -71.89 } });
    const whole = { served_provinces: ['QC'], served_cities: {} };
    await expect(service(whole).coordinatesFor('J1H 1A1', 'Sherbrooke')).resolves.toEqual({ lat: 45.4, lng: -71.89 });
  });
});

describe('the city lists', () => {
  it('are read safely: unknown provinces and empty names dropped, one entry per city', () => {
    expect(servedCitiesOf({ QC: ['Montréal', ' montreal ', '', 'Laval'], XX: ['Nowhere'], ON: [] })).toEqual({ QC: ['Montréal', 'Laval'] });
    expect(servedCitiesOf(null)).toEqual({});
    expect(servedCitiesOf(['QC'])).toEqual({});
  });

  it('compare names without accents or case', () => {
    expect(isCityListed('MONTREAL', ['Montréal'])).toBe(true);
    expect(isCityListed('Longueuil', ['Montréal'])).toBe(false);
    expect(isCityListed(null, ['Montréal'])).toBe(false);
  });

  it('are named in the messages and by the assistant', () => {
    expect(servedAreaFr(['QC'], { QC: ['Montréal', 'Laval', 'Longueuil'] })).toBe('à Montréal, Laval et Longueuil (Québec)');
    expect(servedAreaFr(['QC', 'ON'], { QC: ['Montréal'] })).toBe('à Montréal (Québec) et en Ontario');
    expect(servedAreaEn(['QC'], { QC: ['Montréal'] })).toBe('in Montréal (Quebec)');
  });
});
