import { Module } from '@nestjs/common';

import { CourierModule } from '../courier/courier.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { AnalyticsService } from './analytics.service.js';
import {
  AdminPayoutsController,
  BillingReturnController,
  ConnectReturnController,
  CourierBillingController,
  MerchantBillingController,
} from './billing.controller.js';
import { ConnectService } from './connect.service.js';
import { MerchantPayoutsService } from './merchant-payouts.service.js';
import { PayoutsScheduler } from './payouts.scheduler.js';
import { PayoutScheduleService } from './payout-schedule.service.js';
import { PayoutsService } from './payouts.service.js';
import { RevenueCatClient } from './revenuecat.client.js';
import { RevenueCatWebhookController } from './revenuecat-webhook.controller.js';
import { StripeWebhookController } from './stripe-webhook.controller.js';
import { SubscriptionEnforcementScheduler } from './subscription-enforcement.scheduler.js';
import { SubscriptionEnforcementService } from './subscription-enforcement.service.js';
import { SubscriptionsService } from './subscriptions.service.js';
import {
  AdminStatementsController,
  MerchantStatementsController,
  StatementDownloadController,
} from './statements/statements.controller.js';
import { StatementsScheduler } from './statements/statements.scheduler.js';
import { StatementsService } from './statements/statements.service.js';
import { PayoutRetryService } from './payout-retry.service.js';

/**
 * Phase 7 — the money that moves *after* an order: the platform's 12 % cut, the
 * merchant's 70 $/month, and the courier's weekly payout.
 *
 * Separate from `OrdersModule`, which owns the money moving *during* checkout.
 * They share `PaymentsService` (one Stripe client, one place the key is read)
 * but almost nothing else: taking a payment and settling a week of them are
 * different concerns with different failure modes.
 */
@Module({
  imports: [OrdersModule, LoyaltyModule, CourierModule],
  controllers: [
    MerchantBillingController,
    CourierBillingController,
    AdminPayoutsController,
    ConnectReturnController,
    BillingReturnController,
    // Stripe's one callback. Here rather than in `OrdersModule` because it
    // records subscriptions as well as reconciling order payments.
    StripeWebhookController,
    // RevenueCat's: the subscription bought in the app, through Apple or Google.
    RevenueCatWebhookController,
    MerchantStatementsController,
    AdminStatementsController,
    StatementDownloadController,
  ],
  providers: [
    AnalyticsService,
    ConnectService,
    PayoutsService,
    MerchantPayoutsService,
    PayoutsScheduler,
    PayoutScheduleService,
    PayoutRetryService,
    RevenueCatClient,
    SubscriptionsService,
    SubscriptionEnforcementService,
    SubscriptionEnforcementScheduler,
    StatementsService,
    StatementsScheduler,
  ],
  exports: [
    AnalyticsService,
    // The back office asks it to re-read every shop's payout account before acting on them all.
    ConnectService,
    PayoutsService,
    PayoutsScheduler,
    // The badge on Virements: payouts waiting on the Stripe balance.
    PayoutRetryService,
    SubscriptionsService,
    // The back office moves shops too — an approval, a change of the rule.
    SubscriptionEnforcementService,
    SubscriptionEnforcementScheduler,
    StatementsScheduler,
  ],
})
export class BillingModule {}
