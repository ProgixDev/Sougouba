import { z } from 'zod';
import { bothText } from '../../common/i18n/bilingual.js';

/** One message from the shopper. Capped: a support question is a few lines, and every character is paid for twice. */
export const sendSupportMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, bothText('Message vide', 'Empty message'))
    .max(1000, bothText('Message trop long (1000 caractères au plus)', 'Message too long (1000 characters at most)')),
});

export type SendSupportMessageInput = z.infer<typeof sendSupportMessageSchema>;
