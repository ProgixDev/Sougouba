import { PROVINCE_CODES, provincesOfPostalCode, type ProvinceCode } from './provinces.js';

/**
 * Where Sougouba actually is, for the back office's « Zone desservie »: under
 * each province, the cities where shops and couriers are registered.
 *
 * Shown, not enforced. What an address is accepted on is the province
 * (migration 0091); whether an order can be delivered is a shop near it. This
 * is what an administrator looks at before opening a province, or to see that
 * one is open with nobody there yet. Read from the addresses already stored,
 * so there is no list of cities to keep.
 */

export interface ServedAreaCity {
  /** As most of its shops and couriers wrote it. */
  city: string;
  /** Approved shops, and those taken offline for their subscription: shops customers can be offered. */
  shops: number;
  /** Shops waiting for the team's decision, or asked to correct their file. */
  pendingShops: number;
  /** Approved couriers whose home is there. */
  couriers: number;
}

export interface ServedAreaProvince {
  code: ProvinceCode;
  cities: ServedAreaCity[];
}

export interface PlaceRow {
  city: string | null;
  postalCode: string | null;
}

/** "Montréal", "montreal " and "MONTRÉAL" are one city. */
export function cityKey(city: string): string {
  return city
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type Tally = { names: Map<string, number>; shops: number; pendingShops: number; couriers: number };

/**
 * Groups by province (the postal code's first letter; the first of two for an
 * X code) then by city. A row with no usable postal code or no city is left
 * out: it cannot be placed. Provinces in Canada Post's order, cities with the
 * most shops first.
 */
export function servedArea(input: { shops: PlaceRow[]; pendingShops: PlaceRow[]; couriers: PlaceRow[] }): ServedAreaProvince[] {
  const byProvince = new Map<ProvinceCode, Map<string, Tally>>();

  const count = (row: PlaceRow, field: 'shops' | 'pendingShops' | 'couriers') => {
    const city = row.city?.trim();
    const province = row.postalCode ? provincesOfPostalCode(row.postalCode)[0] : undefined;
    if (!city || !province) return;
    const cities = byProvince.get(province) ?? new Map<string, Tally>();
    byProvince.set(province, cities);
    const key = cityKey(city);
    const tally = cities.get(key) ?? { names: new Map(), shops: 0, pendingShops: 0, couriers: 0 };
    cities.set(key, tally);
    tally.names.set(city, (tally.names.get(city) ?? 0) + 1);
    tally[field] += 1;
  };

  input.shops.forEach((row) => count(row, 'shops'));
  input.pendingShops.forEach((row) => count(row, 'pendingShops'));
  input.couriers.forEach((row) => count(row, 'couriers'));

  return PROVINCE_CODES.filter((code) => byProvince.has(code)).map((code) => ({
    code,
    cities: [...byProvince.get(code)!.values()]
      .map((t) => ({
        city: [...t.names.entries()].sort((a, b) => b[1] - a[1])[0][0],
        shops: t.shops,
        pendingShops: t.pendingShops,
        couriers: t.couriers,
      }))
      .sort((a, b) => b.shops - a.shops || b.couriers - a.couriers || a.city.localeCompare(b.city, 'fr')),
  }));
}
