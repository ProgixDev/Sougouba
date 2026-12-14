import { Body, Controller, HttpCode, HttpStatus, Post, UsePipes } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { bothText } from '../common/i18n/bilingual.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { WaitlistService } from './waitlist.service.js';

export const joinWaitlistSchema = z.object({
  email: z
    .string()
    .trim()
    .max(254, bothText('Adresse trop longue', 'Address too long'))
    .email(bothText('Adresse courriel invalide', 'Invalid email address')),
  source: z.string().trim().min(1).max(40).optional(),
  /**
   * A field the site hides from people. A form that fills it in is a robot:
   * answered as a success, kept nowhere.
   */
  website: z.string().max(200).optional(),
});

export type JoinWaitlistInput = z.infer<typeof joinWaitlistSchema>;

/**
 * No account needed: the web site's « Me prévenir » form, relayed by the
 * site's own server. Rate-limited under `/waitlist` (`common/rate-limit.ts`).
 */
@ApiTags('waitlist')
@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ZodValidationPipe(joinWaitlistSchema))
  async join(@Body() body: JoinWaitlistInput): Promise<{ ok: true }> {
    if (!body.website) await this.waitlist.join(body.email, body.source ?? 'landing');
    return { ok: true };
  }
}
