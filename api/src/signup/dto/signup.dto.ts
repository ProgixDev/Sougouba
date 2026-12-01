import { z } from 'zod';
import { bothText } from '../../common/i18n/bilingual.js';

/** Lower-cased once here, so the codes table (keyed by address) never sees two spellings of one inbox. */
const email = z.string().trim().toLowerCase().email(bothText('Adresse courriel invalide', 'Invalid email address'));

export const startEmailSchema = z.object({ email });
export type StartEmailInput = z.infer<typeof startEmailSchema>;

export const verifyEmailSchema = z.object({
  email,
  code: z.string().trim().regex(/^\d{6}$/, bothText('Le code contient 6 chiffres', 'The code is 6 digits')),
});
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
