import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';

import { createAddressSchema } from '../addresses/dto/address.dto.js';
import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import { GeoService } from './geo.service.js';
import {
  isPostalCodeServed,
  provincesOfPostalCode,
  servedAreaEn,
  servedAreaFr,
  servedProvincesOf,
  PROVINCE_CODES,
} from './provinces.js';

/**
 * Where an address is accepted (migration 0091). The schema checks the format
 * — a city written, a Canadian postal code; whether Sougouba delivers there is
 * the provinces ticked in the back office, checked by `GeoService` when the
 * address is saved.
 */
describe('createAddressSchema — the format', () => {
  const base = { label: 'Domicile', street: '1420 Rue Sainte-Catherine Ouest' };

  it('accepts any city in Canada: the province decides, not a list of cities', () => {
    expect(createAddressSchema.safeParse({ ...base, city: 'Trois-Rivières', postalCode: 'G8T 1A1' }).success).toBe(true);
    expect(createAddressSchema.safeParse({ ...base, city: 'Toronto', postalCode: 'M5V 2T6' }).success).toBe(true);
  });

  it('no longer compares the city with the postal code', () => {
    // A Laval code filed under Montréal: refused before, kept now — the
    // city is what the person wrote; the map search fills it in.
    expect(createAddressSchema.safeParse({ ...base, city: 'Montréal', postalCode: 'H7S 1Y7' }).success).toBe(true);
  });

  it('rejects an empty city', () => {
    expect(createAddressSchema.safeParse({ ...base, city: '  ', postalCode: 'H2S 3K9' }).success).toBe(false);
  });

  it('rejects a malformed postal code', () => {
    expect(createAddressSchema.safeParse({ ...base, city: 'Montréal', postalCode: 'H3G1' }).success).toBe(false);
  });

  it('rejects a postal code no Canadian code starts with', () => {
    for (const code of ['D1A 1A1', 'W1A 1A1', 'Z9Z 9Z9']) {
      expect(createAddressSchema.safeParse({ ...base, city: 'Montréal', postalCode: code }).success).toBe(false);
    }
  });

  it('normalizes a lowercase, unspaced postal code on the way out', () => {
    const result = createAddressSchema.safeParse({ ...base, city: 'Montréal', postalCode: 'h1x1g8' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.postalCode).toBe('H1X 1G8');
  });
});

describe('provinces', () => {
  it('reads the province from the postal code’s first letter', () => {
    expect(provincesOfPostalCode('H2S 3K9')).toEqual(['QC']);
    expect(provincesOfPostalCode('g1r 4p5')).toEqual(['QC']);
    expect(provincesOfPostalCode('M5V 2T6')).toEqual(['ON']);
    expect(provincesOfPostalCode('V6B 1A1')).toEqual(['BC']);
    expect(provincesOfPostalCode('X1A 2P7')).toEqual(['NT', 'NU']);
    expect(provincesOfPostalCode('D1A 1A1')).toEqual([]);
  });

  it('serves a postal code only in a ticked province', () => {
    expect(isPostalCodeServed('H2S 3K9', ['QC'])).toBe(true);
    expect(isPostalCodeServed('M5V 2T6', ['QC'])).toBe(false);
    expect(isPostalCodeServed('M5V 2T6', ['QC', 'ON'])).toBe(true);
    // Nunavut ticked alone still serves an X code.
    expect(isPostalCodeServed('X0A 0H0', ['NU'])).toBe(true);
  });

  it('reads the setting safely: unknown codes dropped, Québec when nothing is left', () => {
    expect(servedProvincesOf(['ON', 'QC', 'XX'])).toEqual(['QC', 'ON']);
    expect(servedProvincesOf([])).toEqual(['QC']);
    expect(servedProvincesOf(null)).toEqual(['QC']);
  });

  it('words the area for the assistant and the error message', () => {
    expect(servedAreaFr(['QC'])).toBe('au Québec');
    expect(servedAreaFr(['ON', 'QC'])).toBe('au Québec et en Ontario');
    expect(servedAreaFr([...PROVINCE_CODES])).toBe('partout au Canada');
    expect(servedAreaEn(['QC'])).toBe('in Quebec');
    expect(servedAreaEn([...PROVINCE_CODES])).toBe('across Canada');
  });
});

describe('GeoService.assertServed', () => {
  function service(servedProvinces: unknown, failRead = false) {
    const db = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () =>
              failRead ? { data: null, error: { message: 'down' } } : { data: { served_provinces: servedProvinces }, error: null },
          }),
        }),
      }),
    } as unknown as Db;
    return new GeoService({ get: () => null } as unknown as ConfigService<Env, true>, db);
  }

  it('lets an address in a ticked province through', async () => {
    await expect(service(['QC']).assertServed('H2S 3K9')).resolves.toBeUndefined();
  });

  it('refuses one elsewhere, saying where Sougouba delivers', async () => {
    const refused = service(['QC']).assertServed('M5V 2T6');
    await expect(refused).rejects.toBeInstanceOf(BadRequestException);
    await expect(service(['QC']).assertServed('M5V 2T6')).rejects.toThrow('Nous livrons au Québec');
  });

  it('follows the back office at once: Ontario ticked, Toronto accepted', async () => {
    await expect(service(['QC', 'ON']).assertServed('M5V 2T6')).resolves.toBeUndefined();
  });

  it('judges on Québec when the setting cannot be read', async () => {
    await expect(service(null, true).assertServed('H2S 3K9')).resolves.toBeUndefined();
    await expect(service(null, true).assertServed('M5V 2T6')).rejects.toBeInstanceOf(BadRequestException);
  });
});
