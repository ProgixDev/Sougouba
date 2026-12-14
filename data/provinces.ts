/**
 * Canada's provinces and territories, and which one a postal code is in.
 *
 * Where Sougouba delivers is a list of these, chosen in the back office and
 * read from `GET /geo/served-provinces` (migration 0091). It replaced the four
 * cities this app used to list in `data/cities.ts`: Sougouba opens in Québec
 * and then the rest of Canada, a province at a time, without a new version of
 * the app.
 *
 * The province is read from the postal code's first letter. Direct port of
 * `api/src/geo/provinces.ts` — change both together. The server is the one
 * that refuses an address; what is here lets a form say so while the person
 * is still typing.
 */

export const PROVINCE_CODES = ['NL', 'NS', 'PE', 'NB', 'QC', 'ON', 'MB', 'SK', 'AB', 'BC', 'NT', 'NU', 'YT'] as const;

export type ProvinceCode = (typeof PROVINCE_CODES)[number];

/** Where Sougouba delivers until the server has said: the launch rule. */
export const DEFAULT_SERVED_PROVINCES: ProvinceCode[] = ['QC'];

const BY_FIRST_LETTER: Record<string, ProvinceCode[]> = {
  A: ['NL'],
  B: ['NS'],
  C: ['PE'],
  E: ['NB'],
  G: ['QC'],
  H: ['QC'],
  J: ['QC'],
  K: ['ON'],
  L: ['ON'],
  M: ['ON'],
  N: ['ON'],
  P: ['ON'],
  R: ['MB'],
  S: ['SK'],
  T: ['AB'],
  V: ['BC'],
  X: ['NT', 'NU'],
  Y: ['YT'],
};

export function isProvinceCode(value: unknown): value is ProvinceCode {
  return typeof value === 'string' && (PROVINCE_CODES as readonly string[]).includes(value);
}

/** The provinces a postal code may be in — none for a code no Canadian postal code starts with. */
export function provincesOfPostalCode(postalCode: string): ProvinceCode[] {
  return BY_FIRST_LETTER[postalCode.trim().charAt(0).toUpperCase()] ?? [];
}

/** Known codes only, in Canada Post's order; the launch rule when nothing usable is left. */
export function servedProvincesOf(value: unknown): ProvinceCode[] {
  const list = Array.isArray(value) ? value.filter(isProvinceCode) : [];
  const ordered = PROVINCE_CODES.filter((code) => list.includes(code));
  return ordered.length > 0 ? ordered : [...DEFAULT_SERVED_PROVINCES];
}

/**
 * The last list the server gave, for the form schemas: a resolver is
 * synchronous and cannot wait for a request. `data/api/geo.ts` fills it.
 */
let servedNow: ProvinceCode[] = [...DEFAULT_SERVED_PROVINCES];

export function rememberServedProvinces(list: readonly string[]): ProvinceCode[] {
  servedNow = servedProvincesOf(list);
  return servedNow;
}

export function currentServedProvinces(): ProvinceCode[] {
  return servedNow;
}

/** Whether Sougouba delivers where this postal code is, as far as the app knows. */
export function isPostalCodeServed(postalCode: string, served: readonly string[] = servedNow): boolean {
  return provincesOfPostalCode(postalCode).some((p) => served.includes(p));
}

/**
 * Per province, the cities it is limited to (migration 0092); a province
 * absent is served whole. Port of `servedCitiesOf` in `api/src/geo/provinces.ts`.
 */
export type ServedCities = Partial<Record<ProvinceCode, string[]>>;

/** "Montréal", "montreal " and "MONTRÉAL" are one city. */
export function cityKey(city: string): string {
  return city
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function servedCitiesOf(value: unknown): ServedCities {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: ServedCities = {};
  for (const [code, list] of Object.entries(value as Record<string, unknown>)) {
    if (!isProvinceCode(code) || !Array.isArray(list)) continue;
    const cities = list.filter((c): c is string => typeof c === 'string' && cityKey(c).length > 0).map((c) => c.trim());
    if (cities.length > 0) out[code] = cities;
  }
  return out;
}

let citiesNow: ServedCities = {};

export function rememberServedCities(value: unknown): ServedCities {
  citiesNow = servedCitiesOf(value);
  return citiesNow;
}

/** Every city some province is limited to — what the address forms offer to pick from. Empty: type any city. */
export function currentListedCities(): string[] {
  return currentServedProvinces().flatMap((code) => citiesNow[code] ?? []);
}

/** The cities this postal code's province is limited to; empty when it is served whole or unknown yet. */
export function listedCitiesFor(postalCode: string | undefined): string[] {
  const province = postalCode ? provincesOfPostalCode(postalCode)[0] : undefined;
  return province ? (citiesNow[province] ?? []) : [];
}

/**
 * Whether the city written is allowed for this postal code's province: always,
 * when the province is served whole. The server checks the real place again
 * on save; this lets the form say so first.
 */
export function isCityAllowed(postalCode: string, city: string, cities: ServedCities = citiesNow): boolean {
  const province = provincesOfPostalCode(postalCode)[0];
  const list = province ? cities[province] : undefined;
  if (!list || list.length === 0) return true;
  const key = cityKey(city);
  return list.some((listed) => cityKey(listed) === key);
}
