/**
 * Canadian postal codes: their shape, and one way of writing them.
 *
 * What is left of the served-cities table once the four cities gave way to
 * the provinces ticked in the back office (`data/provinces.ts`, migration
 * 0091). Lives in `data/` because the form schemas and the API modules both
 * need it, and `data/` must not import from `lib/`.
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
