import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Redirect, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeController, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { RequirePermission } from '../admin/permissions.js';
import { AdminGuard } from '../auth/admin.guard.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { paginationSchema, type Pagination } from '../catalog/dto/query.dto.js';
import { CouriersService } from '../courier/couriers.service.js';
import { PaymentsService } from '../orders/payments.service.js';
import { AnalyticsService } from './analytics.service.js';
import { ConnectService } from './connect.service.js';
import { MerchantPayoutsService } from './merchant-payouts.service.js';
import { SubscriptionsService } from './subscriptions.service.js';
import { PayoutRetryService } from './payout-retry.service.js';
import { PayoutScheduleService } from './payout-schedule.service.js';
import {
  payoutAttemptQuerySchema,
  payoutOwedQuerySchema,
  PayoutsService,
  type PayoutAttemptQuery,
  type PayoutOwedQuery,
} from './payouts.service.js';
import { both, bothText } from '../common/i18n/bilingual.js';

const analyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(7),
});
type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

/**
 * Where the onboarding flow sends the browser back to.
 *
 * Both are required and both are validated as URLs: Stripe redirects to
 * whatever it is given, so an unvalidated value here is an open redirect
 * wearing a payments URL.
 */
const onboardSchema = z.object({
  returnUrl: z.url(bothText('URL de retour requise', 'Return URL required')),
  refreshUrl: z.url(bothText('URL de reprise requise', 'Resume URL required')),
});
type OnboardInput = z.infer<typeof onboardSchema>;

/**
 * Where Stripe's checkout sends the merchant: back on success, and back if they
 * give up. Validated as URLs for the same reason as the onboarding pair.
 */
const subscribeSchema = z.object({
  successUrl: z.url(bothText('URL de retour requise', 'Return URL required')),
  cancelUrl: z.url(bothText('URL d’annulation requise', 'Cancel URL required')),
});
type SubscribeInput = z.infer<typeof subscribeSchema>;

const portalSchema = z.object({ returnUrl: z.url(bothText('URL de retour requise', 'Return URL required')) });
type PortalInput = z.infer<typeof portalSchema>;

const merchantPayoutHistorySchema = paginationSchema.extend({ vendorId: z.uuid().optional() });
type MerchantPayoutHistoryQuery = z.infer<typeof merchantPayoutHistorySchema>;

@ApiTags('merchant')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller('vendors/me')
export class MerchantBillingController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly connect: ConnectService,
    private readonly subscriptions: SubscriptionsService,
    private readonly merchantPayouts: MerchantPayoutsService
  ) {}

  /** The merchant dashboard's numbers, computed server-side instead of shipped as raw rows. */
  @Get('analytics')
  analyticsFor(@CurrentUser() userId: string, @Query(new ZodValidationPipe(analyticsQuerySchema)) query: AnalyticsQuery) {
    return this.analytics.forOwner(userId, query.days);
  }

  /** The live commission rate and monthly subscription — the app's hardcoded pair is only a loading fallback. */
  @Get('plan')
  plan() {
    return this.analytics.plan();
  }

  @Post('stripe/onboard')
  onboard(@CurrentUser() userId: string, @Body(new ZodValidationPipe(onboardSchema)) body: OnboardInput) {
    return this.connect.onboardVendor(userId, body.returnUrl, body.refreshUrl);
  }

  @Get('stripe/status')
  status(@CurrentUser() userId: string) {
    return this.connect.vendorStatus(userId);
  }

  /**
   * What the shop will be paid next, when, and the last few payments — the
   * « Versements » card. The Stripe account's own state is `stripe/status`.
   */
  @Get('payouts')
  payouts(@CurrentUser() userId: string) {
    return this.merchantPayouts.summaryFor(userId);
  }

  // ── the monthly subscription (CDC addendum §05) ───────────────────────────

  /** Where the shop's subscription stands, re-read from Stripe. */
  @Get('subscription')
  subscription(@CurrentUser() userId: string) {
    return this.subscriptions.statusFor(userId);
  }

  /** A link to Stripe's hosted checkout, to enter a card and start the subscription. */
  @Post('subscription/checkout')
  subscribe(@CurrentUser() userId: string, @Body(new ZodValidationPipe(subscribeSchema)) body: SubscribeInput) {
    return this.subscriptions.startCheckout(userId, body);
  }

  /** A link to Stripe's portal: change the card, read the invoices, cancel. */
  @Post('subscription/portal')
  portal(@CurrentUser() userId: string, @Body(new ZodValidationPipe(portalSchema)) body: PortalInput) {
    return this.subscriptions.openPortal(userId, body.returnUrl);
  }

  /**
   * The app has just bought or restored the subscription through Apple or
   * Google: read it from RevenueCat now, and answer with where the shop stands.
   */
  @Post('subscription/store-sync')
  storeSync(@CurrentUser() userId: string) {
    return this.subscriptions.refreshFromStore(userId);
  }
}

@ApiTags('courier')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller('couriers/me')
export class CourierBillingController {
  constructor(
    private readonly connect: ConnectService,
    private readonly payouts: PayoutsService,
    private readonly couriers: CouriersService,
    private readonly schedule: PayoutScheduleService
  ) {}

  /**
   * Replaces the bank-details form entirely.
   *
   * The mobile app's courier signup collects a transit and account number as
   * plain strings; this API never accepts them and never stores them. Stripe's
   * hosted onboarding collects the banking, and what comes back is an id.
   */
  @Post('stripe/onboard')
  onboard(@CurrentUser() userId: string, @Body(new ZodValidationPipe(onboardSchema)) body: OnboardInput) {
    return this.connect.onboardCourier(userId, body.returnUrl, body.refreshUrl);
  }

  @Get('stripe/status')
  status(@CurrentUser() userId: string) {
    return this.connect.courierStatus(userId);
  }

  /**
   * What is owed but not yet paid — the real version of `pendingPayoutCad`,
   * which never moved a cent — and when it goes: the day the back office sets.
   */
  @Get('payouts/pending')
  async pending(@CurrentUser() userId: string) {
    const courierId = await this.couriers.courierIdFor(userId);
    const [pending, schedule] = await Promise.all([this.payouts.pendingFor(courierId), this.schedule.view()]);
    return { ...pending, nextPayoutOn: schedule.nextPayoutOn };
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard, AdminGuard)
@Controller('admin/payouts')
export class AdminPayoutsController {
  constructor(
    private readonly payouts: PayoutsService,
    private readonly merchantPayouts: MerchantPayoutsService,
    private readonly payments: PaymentsService,
    private readonly connect: ConnectService,
    private readonly retry: PayoutRetryService,
    private readonly schedule: PayoutScheduleService
  ) {}

  /**
   * The Stripe balance beside what the next runs will draw on it, and the
   * payouts already refused for want of it — they go again on their own.
   */
  @RequirePermission('payouts.view')
  @Get('balance')
  balance() {
    return this.retry.balanceReport();
  }

  /** Owed, paid over 30 days, failures, the last run — and the day and hour of the next. */
  @RequirePermission('payouts.view')
  @Get('insights')
  async insights() {
    const [insights, schedule] = await Promise.all([this.payouts.insights(), this.schedule.view()]);
    return { ...insights, schedule };
  }

  /** Who is owed, one row per courier. */
  @RequirePermission('payouts.view')
  @Get('owed')
  owed(@Query(new ZodValidationPipe(payoutOwedQuerySchema)) query: PayoutOwedQuery) {
    return this.payouts.owed(query);
  }

  /** Every courier line of every run — the history, and the failures with `status=failed`. */
  @RequirePermission('payouts.view')
  @Get('attempts')
  attempts(@Query(new ZodValidationPipe(payoutAttemptQuerySchema)) query: PayoutAttemptQuery) {
    return this.payouts.attempts(query);
  }

  @RequirePermission('payouts.view')
  @Get('runs')
  runs(@Query(new ZodValidationPipe(paginationSchema)) query: Pagination) {
    return this.payouts.runs(query);
  }

  /**
   * Run the weekly batch by hand.
   *
   * The scheduled job is the normal path; this exists because a batch that
   * failed halfway — one courier's transfer erroring after three succeeded —
   * needs a way to be finished without waiting a week. Safe to re-run: the
   * per-courier idempotency key makes a repeat within the same day a no-op at
   * Stripe rather than a second payment. Written to the audit log.
   */
  @RequirePermission('payouts.run')
  @Post('run')
  run(@CurrentUser() actorId: string) {
    if (!this.payments.isConfigured) {
      throw new ServiceUnavailableException(both(
        'Stripe n’est pas configuré sur ce serveur : aucun virement possible',
        'Stripe is not configured on this server: no transfer is possible'
      ));
    }
    return this.payouts.runBatch({ trigger: 'admin', actorId });
  }

  // ── the shops ─────────────────────────────────────────────────────────────

  /** What each shop is owed, largest first, and whether paying has been switched on. */
  @RequirePermission('payouts.view')
  @Get('merchants/owed')
  merchantsOwed() {
    return this.merchantPayouts.owed();
  }

  /**
   * Whether one shop's Stripe account can be paid — shown on the shop's own
   * file, so it asks for the permission that opens that file, not for the
   * payouts one.
   */
  @RequirePermission('vendors.view')
  @Get('merchants/:vendorId/account')
  merchantAccount(@Param('vendorId', ParseUUIDPipe) vendorId: string) {
    return this.connect.vendorPayoutState(vendorId);
  }

  /** Every payment to a shop, made or refused, newest first. `vendorId` narrows it to one shop. */
  @RequirePermission('payouts.view')
  @Get('merchants/history')
  merchantsHistory(@Query(new ZodValidationPipe(merchantPayoutHistorySchema)) query: MerchantPayoutHistoryQuery) {
    return this.merchantPayouts.history(query);
  }

  /**
   * Pay the shops now rather than on Friday.
   *
   * For the same reason as the couriers' button: a run that failed for one
   * shop needs finishing without waiting a week. Safe to press twice — a shop
   * already paid has nothing left to claim, and a payout left open is finished
   * rather than repeated.
   */
  @RequirePermission('payouts.run')
  @Post('merchants/run')
  runMerchants(@CurrentUser() actorId: string) {
    if (!this.payments.isConfigured) {
      throw new ServiceUnavailableException(both(
        'Stripe n’est pas configuré sur ce serveur : aucun virement possible',
        'Stripe is not configured on this server: no transfer is possible'
      ));
    }
    return this.merchantPayouts.runBatch({ trigger: 'admin', actorId });
  }
}

/** Where the app waits for the browser — see `ConnectReturnController`. */
const APP_RETURN_URL = 'sougouba://payouts-return';

/**
 * Where Stripe's hosted onboarding sends the browser back to.
 *
 * An HTTPS hop rather than handing Stripe the app's own scheme: Account Links
 * want a web URL, and this way the app does not depend on whether a custom
 * scheme is accepted. The app passes this route as both `returnUrl` and
 * `refreshUrl`; the in-app browser is waiting for `sougouba://payouts-return`
 * and closes the moment the redirect reaches it.
 *
 * Public on purpose — Stripe's redirect carries no token — and harmless for it:
 * the target is fixed, so this cannot be turned into an open redirect, and the
 * app re-reads the onboarding status from the API rather than trusting `state`.
 */
@ApiExcludeController()
@Controller('stripe/connect')
export class ConnectReturnController {
  @Get('return')
  @Redirect(APP_RETURN_URL, 302)
  back(@Query('state') state?: string) {
    // `refresh` means the link expired before it was finished; the app asks for a new one.
    return { url: `${APP_RETURN_URL}?state=${state === 'refresh' ? 'refresh' : 'done'}` };
  }
}

/** Where the app waits for the browser after Stripe's checkout or portal. */
const APP_SUBSCRIPTION_RETURN_URL = 'sougouba://subscription-return';

/**
 * Where Stripe's hosted checkout and portal send the browser back to — the
 * subscription's counterpart of `ConnectReturnController`, and public for the
 * same reason: Stripe's redirect carries no token. The target is fixed, and the
 * app re-reads the subscription from the API rather than believing `state`.
 */
@ApiExcludeController()
@Controller('stripe/billing')
export class BillingReturnController {
  @Get('return')
  @Redirect(APP_SUBSCRIPTION_RETURN_URL, 302)
  back(@Query('state') state?: string) {
    return { url: `${APP_SUBSCRIPTION_RETURN_URL}?state=${state === 'cancel' ? 'cancel' : 'done'}` };
  }
}
