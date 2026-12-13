import { api } from '../http';
import { currentServedProvinces, rememberServedCities, rememberServedProvinces, type ProvinceCode } from '../provinces';

/**
 * Where Sougouba delivers: the provinces ticked in the back office (migration
 * 0091), as Canada Post codes, and per province the cities it is limited to
 * (migration 0092).
 *
 * Kept by `data/provinces.ts` as well, so the address schemas — synchronous —
 * can tell someone their province or city is not served yet while they type,
 * and the city field can offer the cities to pick from. The server re-checks
 * every address on save; this is the early warning, not the rule. Québec,
 * whole, until the answer arrives, or when it cannot be had.
 *
 * `anonymous: true`: read on the sign-up forms, before an account exists.
 */
export async function getServedProvinces(): Promise<ProvinceCode[]> {
  try {
    const { provinces, cities } = await api<{ provinces: string[]; cities?: Record<string, string[]> }>('/geo/served-provinces', {
      anonymous: true,
    });
    rememberServedCities(cities ?? {});
    return rememberServedProvinces(provinces);
  } catch {
    // Offline or an older server: what was last known, Québec at first.
    return currentServedProvinces();
  }
}
