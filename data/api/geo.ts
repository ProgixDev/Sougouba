import { api } from '../http';
import { currentServedProvinces, rememberServedProvinces, type ProvinceCode } from '../provinces';

/**
 * Where Sougouba delivers: the provinces ticked in the back office (migration
 * 0091), as Canada Post codes.
 *
 * Kept by `data/provinces.ts` as well, so the address schemas — synchronous —
 * can tell someone their province is not served yet while they type. The
 * server re-checks every address on save; this is the early warning, not the
 * rule. Québec until the answer arrives, or when it cannot be had.
 *
 * `anonymous: true`: read on the sign-up forms, before an account exists.
 */
export async function getServedProvinces(): Promise<ProvinceCode[]> {
  try {
    const { provinces } = await api<{ provinces: string[] }>('/geo/served-provinces', { anonymous: true });
    return rememberServedProvinces(provinces);
  } catch {
    // Offline or an older server: what was last known, Québec at first.
    return currentServedProvinces();
  }
}
