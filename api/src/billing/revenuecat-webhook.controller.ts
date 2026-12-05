import { timingSafeEqual } from 'node:crypto';

import { Body, Controller, Headers, HttpCode, Logger, Post, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';

import type { Env } from '../config/env.js';
import { both } from '../common/i18n/bilingual.js';
import { SubscriptionsService } from './subscriptions.service.js';

/** The fields of RevenueCat's event that name a subscriber. Everything else in it is ignored. */
interface RcEvent {
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  transferred_from?: string[];
  transferred_to?: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every Sougouba user an event is about. The app identifies a merchant to
 * RevenueCat by their user id, so those are uuids; RevenueCat's anonymous ids
 * (`$RCAnonymousID:…`) belong to nobody here. A transfer names two sides, and
 * both have changed.
 */
export function usersOf(event: RcEvent | undefined): string[] {
  const ids = [
    event?.app_user_id,
    event?.original_app_user_id,
    ...(event?.aliases ?? []),
    ...(event?.transferred_from ?? []),
    ...(event?.transferred_to ?? []),
  ];
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && UUID.test(id)).map((id) => id.toLowerCase()))];
}

/** The header RevenueCat sent is the one set on both sides — with or without `Bearer `. Compared in constant time. */
export function authorized(header: string | undefined, expected: string): boolean {
  if (!header) return false;
  const given = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : header;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * RevenueCat's callback: something happened to a subscription bought in the
 * app — a purchase, a renewal, a failed renewal, a cancellation, a refund.
 *
 * **Unauthenticated by design**, like Stripe's: RevenueCat presents the shared
 * value set in its dashboard as the `Authorization` header, and that check is
 * the whole gate. It is cheap to get past only for someone who knows it, and
 * even then gains nothing: an event is never believed, only taken as a reason
 * to read the subscriber from RevenueCat again (`SubscriptionsService.onStoreEvent`).
 *
 * A handler that throws answers 500 and RevenueCat retries — what a moment
 * where RevenueCat or the database is unreachable needs.
 *
 * Hidden from Swagger, as Stripe's is.
 */
@ApiExcludeController()
@Controller('webhooks/revenuecat')
export class RevenueCatWebhookController {
  private readonly logger = new Logger(RevenueCatWebhookController.name);
  private readonly expected: string | undefined;

  constructor(
    private readonly subscriptions: SubscriptionsService,
    config: ConfigService<Env, true>
  ) {
    this.expected = config.get('REVENUECAT_WEBHOOK_AUTH', { infer: true }) || undefined;
  }

  @Post()
  @HttpCode(200)
  async handle(
    @Headers('authorization') header: string | undefined,
    @Body() body: { event?: RcEvent } | undefined
  ): Promise<{ received: true }> {
    if (!this.expected) {
      this.logger.error('A RevenueCat webhook arrived but REVENUECAT_WEBHOOK_AUTH is empty — set it on this server.');
      throw new ServiceUnavailableException(both('Webhook non configuré', 'Webhook not configured'));
    }
    if (!authorized(header, this.expected)) throw new UnauthorizedException(both('Non autorisé', 'Unauthorized'));

    const users = usersOf(body?.event);
    this.logger.log(`RevenueCat ${body?.event?.type ?? 'event'} for ${users.length ? users.join(', ') : 'nobody here'}`);
    for (const userId of users) await this.subscriptions.onStoreEvent(userId);
    return { received: true };
  }
}
