import { z } from 'zod';

import { normalizePostalCode, POSTAL_CODE_PATTERN } from './postal-code.js';
import { provincesOfPostalCode } from './provinces.js';
import { bothText } from '../common/i18n/bilingual.js';

/**
 * Direct port of `lib/validation/address.ts` in the mobile repo — same
 * rules, same messages (the API's errors are what the app shows verbatim,
 * so drifting the copy here would drift what a shopper sees).
 *
 * The *format* only: a city written, a Canadian postal code. Whether Sougouba
 * delivers there depends on the provinces ticked in the back office, which a
 * schema cannot read — `GeoService.coordinatesFor`, which every saved address
 * goes through, checks that (migration 0091).
 */
export const citySchema = z
  .string()
  .trim()
  .min(1, bothText('Ville requise', 'City required'))
  .max(80, bothText('Nom de ville trop long', 'City name too long'));

export const postalCodeSchema = z
  .string()
  .trim()
  .regex(POSTAL_CODE_PATTERN, bothText('Code postal invalide (ex. H2S 3K9)', 'Invalid postal code (e.g. H2S 3K9)'))
  // No Canadian postal code starts with D, F, I, O, Q, U, W or Z.
  .refine((code) => provincesOfPostalCode(code).length > 0, bothText('Code postal invalide (ex. H2S 3K9)', 'Invalid postal code (e.g. H2S 3K9)'))
  .transform(normalizePostalCode);
