/**
 * Canada's provinces and territories, and which one a postal code is in.
 *
 * Where Sougouba delivers is a list of these, chosen in the back office
 * (`platform_settings.served_provinces`, migration 0091). It replaced a list of
 * four cities written here: Sougouba opens in Québec and then the rest of
 * Canada, a province at a time, without a new version of the app.
 *
 * The province is read from the postal code's first letter, which Canada Post
 * gives to one province or territory each (X is shared by the Northwest
 * Territories and Nunavut: such a code counts as either). Direct port of
 * `data/provinces.ts` in the mobile app — change both together.
 */

export const PROVINCE_CODES = ['NL', 'NS', 'PE', 'NB', 'QC', 'ON', 'MB', 'SK', 'AB', 'BC', 'NT', 'NU', 'YT'] as const;

export type ProvinceCode = (typeof PROVINCE_CODES)[number];

/** Where Sougouba delivers before anything is chosen: the database column's default. */
export const DEFAULT_SERVED_PROVINCES: ProvinceCode[] = ['QC'];

/** The provinces a postal code's first letter belongs to. */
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

/** The names a customer reads, after « au » / « en » where a sentence needs it. */
export const PROVINCE_NAMES: Record<ProvinceCode, { fr: string; en: string; frIn: string }> = {
  NL: { fr: 'Terre-Neuve-et-Labrador', en: 'Newfoundland and Labrador', frIn: 'à Terre-Neuve-et-Labrador' },
  NS: { fr: 'Nouvelle-Écosse', en: 'Nova Scotia', frIn: 'en Nouvelle-Écosse' },
  PE: { fr: 'Île-du-Prince-Édouard', en: 'Prince Edward Island', frIn: 'à l’Île-du-Prince-Édouard' },
  NB: { fr: 'Nouveau-Brunswick', en: 'New Brunswick', frIn: 'au Nouveau-Brunswick' },
  QC: { fr: 'Québec', en: 'Quebec', frIn: 'au Québec' },
  ON: { fr: 'Ontario', en: 'Ontario', frIn: 'en Ontario' },
  MB: { fr: 'Manitoba', en: 'Manitoba', frIn: 'au Manitoba' },
  SK: { fr: 'Saskatchewan', en: 'Saskatchewan', frIn: 'en Saskatchewan' },
  AB: { fr: 'Alberta', en: 'Alberta', frIn: 'en Alberta' },
  BC: { fr: 'Colombie-Britannique', en: 'British Columbia', frIn: 'en Colombie-Britannique' },
  NT: { fr: 'Territoires du Nord-Ouest', en: 'Northwest Territories', frIn: 'dans les Territoires du Nord-Ouest' },
  NU: { fr: 'Nunavut', en: 'Nunavut', frIn: 'au Nunavut' },
  YT: { fr: 'Yukon', en: 'Yukon', frIn: 'au Yukon' },
};

export function isProvinceCode(value: unknown): value is ProvinceCode {
  return typeof value === 'string' && (PROVINCE_CODES as readonly string[]).includes(value);
}

/** The provinces a postal code may be in — none for a code no Canadian postal code starts with. */
export function provincesOfPostalCode(postalCode: string): ProvinceCode[] {
  const letter = postalCode.trim().charAt(0).toUpperCase();
  return BY_FIRST_LETTER[letter] ?? [];
}

/** Whether Sougouba delivers where this postal code is. */
export function isPostalCodeServed(postalCode: string, served: readonly string[]): boolean {
  return provincesOfPostalCode(postalCode).some((p) => served.includes(p));
}

/**
 * The setting as stored, made safe to read: known codes only, in Canada
 * Post's order, Québec when nothing usable is left. Never throws — a settings
 * row that cannot be read must not stop every address being saved.
 */
export function servedProvincesOf(value: unknown): ProvinceCode[] {
  const list = Array.isArray(value) ? value.filter(isProvinceCode) : [];
  const ordered = PROVINCE_CODES.filter((code) => list.includes(code));
  return ordered.length > 0 ? ordered : [...DEFAULT_SERVED_PROVINCES];
}

/** Every province and territory is ticked. */
export function servesAllOfCanada(served: readonly string[]): boolean {
  return PROVINCE_CODES.every((code) => served.includes(code));
}

/**
 * Per province, the cities it is limited to (migration 0092): `{ QC: ['Montréal',
 * 'Laval'] }`. A province absent, or with no cities, is served whole.
 */
export type ServedCities = Partial<Record<ProvinceCode, string[]>>;

/** Most cities one province can be limited to — a list longer than this is a province. */
export const MAX_CITIES_PER_PROVINCE = 200;

/** "Montréal", "montreal " and "MONTRÉAL" are one city; so are "Saint-Jean" and "saint jean". */
export function cityKey(city: string): string {
  return city
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * The setting as stored, made safe to read: known provinces only, names
 * trimmed, one entry per city whatever its spelling, in the order written.
 * Never throws — an unreadable value means no city is limited.
 */
export function servedCitiesOf(value: unknown): ServedCities {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: ServedCities = {};
  for (const [code, list] of Object.entries(value as Record<string, unknown>)) {
    if (!isProvinceCode(code) || !Array.isArray(list)) continue;
    const seen = new Set<string>();
    const cities: string[] = [];
    for (const raw of list) {
      if (typeof raw !== 'string') continue;
      const city = raw.trim().slice(0, 80);
      const key = cityKey(city);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      cities.push(city);
      if (cities.length >= MAX_CITIES_PER_PROVINCE) break;
    }
    if (cities.length > 0) out[code] = cities;
  }
  return out;
}

/** The cities a province is limited to, or null when it is served whole. */
export function citiesLimitFor(province: ProvinceCode, cities: ServedCities): string[] | null {
  const list = cities[province];
  return list && list.length > 0 ? list : null;
}

/** Whether a city name is one of the list, however it is spelled. */
export function isCityListed(city: string | null | undefined, list: readonly string[]): boolean {
  if (!city) return false;
  const key = cityKey(city);
  return key.length > 0 && list.some((listed) => cityKey(listed) === key);
}

function joinFr(parts: string[]): string {
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}`;
}

function joinEn(parts: string[]): string {
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * Where Sougouba delivers, as a sentence ends: « au Québec », « au Québec et
 * en Ontario », « à Montréal et Laval (Québec) », « partout au Canada ».
 */
export function servedAreaFr(served: readonly string[], cities: ServedCities = {}): string {
  const list = servedProvincesOf(served);
  if (servesAllOfCanada(list) && list.every((code) => !citiesLimitFor(code, cities))) return 'partout au Canada';
  return joinFr(
    list.map((code) => {
      const limit = citiesLimitFor(code, cities);
      return limit ? `à ${joinFr(limit)} (${PROVINCE_NAMES[code].fr})` : PROVINCE_NAMES[code].frIn;
    })
  );
}

/** The same in English: "in Quebec", "in Montréal and Laval (Quebec)", "across Canada". */
export function servedAreaEn(served: readonly string[], cities: ServedCities = {}): string {
  const list = servedProvincesOf(served);
  if (servesAllOfCanada(list) && list.every((code) => !citiesLimitFor(code, cities))) return 'across Canada';
  return `in ${joinEn(
    list.map((code) => {
      const limit = citiesLimitFor(code, cities);
      return limit ? `${joinEn(limit)} (${PROVINCE_NAMES[code].en})` : PROVINCE_NAMES[code].en;
    })
  )}`;
}
