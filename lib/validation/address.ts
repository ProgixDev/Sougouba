import { z } from 'zod';

import { normalizePostalCode, POSTAL_CODE_PATTERN } from '@/data/cities';
import { isPostalCodeServed, provincesOfPostalCode } from '@/data/provinces';

/**
 * The city and postal code rules, written once — for the customer's address
 * book, the shop and the courier.
 *
 * The city is what the person wrote (the map search fills it in): Sougouba no
 * longer delivers to a list of cities but to the provinces ticked in the back
 * office (migration 0091), read from the postal code. The province check here
 * uses the last list the server gave (`data/provinces.ts`) so a form can say
 * so before anything is sent; the server checks again on save, and it is the
 * one that refuses.
 */

export const citySchema = z
  .string()
  .trim()
  .min(1, 'validation.city.required')
  .max(80, 'validation.city.tooLong');

export const postalCodeSchema = z
  .string()
  .trim()
  .regex(POSTAL_CODE_PATTERN, 'validation.address.postalCodeInvalid')
  // No Canadian postal code starts with D, F, I, O, Q, U, W or Z.
  .refine((code) => provincesOfPostalCode(code).length > 0, 'validation.address.postalCodeInvalid')
  // Stored one way, whatever was typed: " h2s3k9" and "H2S 3K9" must not be
  // two different places.
  .transform(normalizePostalCode);

/** Attach to any object holding a postal code: is it in a province Sougouba serves? */
export function refinePostalCodeServed<T extends { postalCode: string }>(values: T, ctx: z.RefinementCtx): void {
  if (provincesOfPostalCode(values.postalCode).length === 0) return; // already said: invalid
  if (isPostalCodeServed(values.postalCode)) return;
  ctx.addIssue({ code: 'custom', path: ['postalCode'], message: 'validation.address.provinceUnserved' });
}
