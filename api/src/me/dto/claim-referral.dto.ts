import { z } from 'zod';
import { bothText } from '../../common/i18n/bilingual.js';

export const claimReferralSchema = z.object({
  code: z.string().trim().min(1, bothText('Code requis', 'Code required')),
});

export type ClaimReferralInput = z.infer<typeof claimReferralSchema>;
