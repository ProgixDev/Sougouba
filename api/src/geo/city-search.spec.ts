import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import { GeoService } from './geo.service.js';

/**
 * Only real cities go on a province's list (migration 0092): the back office
 * offers Mapbox's cities of that province, and a save is checked again.
 */
const PLACES: Record<string, { name: string; region: string }[]> = {
  calg: [
    { name: 'Calgary', region: 'AB' },
    { name: 'Cảng Coral', region: 'NU' },
  ],
  calgary: [{ name: 'Calgary', region: 'AB' }],
  montreal: [
    { name: 'Montréal', region: 'QC' },
    { name: 'Montréal-Nord', region: 'QC' },
  ],
  uok: [],
};

function geo(token: string | null = 'sk.test') {
  const fetchMock = vi.fn(async (input: URL | string) => {
    const q = (new URL(String(input)).searchParams.get('q') ?? '').toLowerCase();
    const features = (PLACES[q] ?? []).map((p) => ({
      geometry: { coordinates: [0, 0] },
      properties: { name: p.name, context: { region: { region_code: p.region } } },
    }));
    return { ok: true, status: 200, json: async () => ({ features }) } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return { service: new GeoService({ get: () => token } as unknown as ConfigService<Env, true>, {} as Db), fetchMock };
}

afterEach(() => vi.unstubAllGlobals());

describe('GeoService.searchCities', () => {
  it('offers the cities of the province only', async () => {
    expect(await geo().service.searchCities('AB', 'calg')).toEqual(['Calgary']);
  });

  it('asks nothing for one letter, and offers nothing without a token', async () => {
    const one = geo();
    expect(await one.service.searchCities('QC', 'm')).toEqual([]);
    expect(one.fetchMock).not.toHaveBeenCalled();
    expect(await geo(null).service.searchCities('QC', 'montreal')).toEqual([]);
  });
});

describe('GeoService.officialCities', () => {
  it('writes each city as Mapbox spells it', async () => {
    expect(await geo().service.officialCities({ QC: ['montreal'] }, {})).toEqual({ QC: ['Montréal'] });
  });

  it('refuses a city that does not exist in its province, naming it', async () => {
    await expect(geo().service.officialCities({ AB: ['uok'] }, {})).rejects.toBeInstanceOf(BadRequestException);
    await expect(geo().service.officialCities({ AB: ['uok'] }, {})).rejects.toThrow('uok (Alberta)');
  });

  it('keeps a city already saved without asking Mapbox again', async () => {
    const { service, fetchMock } = geo();
    expect(await service.officialCities({ QC: ['Montréal'] }, { QC: ['Montréal'] })).toEqual({ QC: ['Montréal'] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
