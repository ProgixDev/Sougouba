/**
 * Canadian postal codes: their shape, and one way of writing them.
 *
 * What was left of `cities.ts` once the four served cities gave way to the
 * provinces ticked in the back office (migration 0091, `provinces.ts`).
 */

export const POSTAL_CODE_PATTERN = /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/;

/**
 * "h2s3k9", "H2S-3K9" and "h2s 3k9" are the same address written by three
 * people. Stored one way — upper case, one space — so a lookup, a comparison
 * and a receipt all see the same string.
 */
export function normalizePostalCode(raw: string): string {
  const bare = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return bare.length > 3 ? `${bare.slice(0, 3)} ${bare.slice(3)}` : bare;
}
