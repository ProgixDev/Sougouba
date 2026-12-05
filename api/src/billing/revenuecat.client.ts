import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.js';
import { both } from '../common/i18n/bilingual.js';

const API_URL = 'https://api.revenuecat.com/v1/subscribers/';

/** The entitlement the merchant's monthly subscription unlocks, as named in RevenueCat. */
export const MERCHANT_ENTITLEMENT = 'merchant_subscription';

/** A store answers in a second or two; past this the merchant's screen falls back to what was recorded. */
const TIMEOUT_MS = 10_000;

/** The two stores this subscription is sold through. RevenueCat knows others (promotional, Stripe…) that are not ours. */
export type StoreSource = 'app_store' | 'play_store';

/** One store subscription, as RevenueCat's API v1 reports it. Only the fields read here. */
interface RcSubscription {
  store?: string;
  expires_date?: string | null;
  grace_period_expires_date?: string | null;
  unsubscribe_detected_at?: string | null;
  billing_issues_detected_at?: string | null;
  refunded_at?: string | null;
  is_sandbox?: boolean;
  price?: { amount?: number; currency?: string } | null;
}

/** `GET /v1/subscribers/{id}`'s `subscriber`. */
export interface RcSubscriber {
  entitlements?: Record<string, { expires_date?: string | null; product_identifier?: string }>;
  subscriptions?: Record<string, RcSubscription>;
}

/** Where a shop's store subscription stands, in the terms `merchant_subscriptions` keeps. */
export interface StoreSubscription {
  source: StoreSource;
  status: 'active' | 'past_due' | 'canceled';
  /** The end of the month paid for — or, once it has lapsed, when it did. Null for a lifetime grant. */
  currentPeriodEnd: string | null;
  /** Set once the merchant has turned renewal off: the subscription runs until then. */
  cancelAt: string | null;
  /** What the store charges, when it charges in Canadian dollars. */
  priceCad: number | null;
  sandbox: boolean;
}

const later = (date: string | null | undefined, now: Date): boolean =>
  Boolean(date) && new Date(date as string).getTime() > now.getTime();

/**
 * A RevenueCat subscriber, as the shop's subscription. Null when it never
 * bought this one through a store.
 *
 * The store decides; this only translates:
 * - **Paid up** — `active`. Paid up while the store says a renewal failed
 *   (Apple's billing grace) is `past_due`: the shop still sells, and is told.
 * - **Lapsed on a failed renewal** the merchant did not cancel — `past_due`.
 *   Apple and Google retry the card for weeks; whether the shop keeps selling
 *   meanwhile is the grace period in the back office, as it is for Stripe.
 * - **Refunded**, even before the month paid for ends — `canceled`.
 * - **Lapsed otherwise** — cancelled, expired — `canceled`.
 */
export function storeSubscriptionFrom(subscriber: RcSubscriber | null | undefined, now: Date): StoreSubscription | null {
  const entitlement = subscriber?.entitlements?.[MERCHANT_ENTITLEMENT];
  const productId = entitlement?.product_identifier;
  const subscription = productId ? subscriber?.subscriptions?.[productId] : undefined;
  if (!subscription || (subscription.store !== 'app_store' && subscription.store !== 'play_store')) return null;

  const expires = subscription.expires_date ?? null;
  // A refund ends it at once, whatever date the month paid for would have ended on.
  const paidUp =
    !subscription.refunded_at &&
    (expires === null || later(expires, now) || later(subscription.grace_period_expires_date, now));
  const billingIssue = Boolean(subscription.billing_issues_detected_at);
  const status = paidUp
    ? billingIssue
      ? 'past_due'
      : 'active'
    : billingIssue && !subscription.unsubscribe_detected_at && !subscription.refunded_at
      ? 'past_due'
      : 'canceled';

  const price = subscription.price;
  return {
    source: subscription.store,
    status,
    currentPeriodEnd: expires,
    cancelAt: paidUp && subscription.unsubscribe_detected_at ? expires : null,
    priceCad: price?.currency === 'CAD' && typeof price.amount === 'number' ? price.amount : null,
    sandbox: subscription.is_sandbox === true,
  };
}

/**
 * The one call this API makes to RevenueCat: where a subscriber stands.
 *
 * RevenueCat holds the receipts from Apple and Google and checks them with the
 * stores; this server never sees a receipt. The app identifies the merchant to
 * RevenueCat with their Sougouba user id, so that id is the subscriber's.
 */
@Injectable()
export class RevenueCatClient {
  private readonly logger = new Logger(RevenueCatClient.name);
  private readonly secretKey: string | undefined;

  constructor(config: ConfigService<Env, true>) {
    this.secretKey = config.get('REVENUECAT_SECRET_KEY', { infer: true }) || undefined;
    if (!this.secretKey) {
      this.logger.warn('REVENUECAT_SECRET_KEY is empty — subscriptions bought in the app are not recorded until it is set.');
    }
  }

  get configured(): boolean {
    return Boolean(this.secretKey);
  }

  /** Where this user's subscription bought in the app stands, or null when they never bought one. */
  async subscriptionOf(userId: string, now = new Date()): Promise<StoreSubscription | null> {
    if (!this.secretKey) return null;
    let response: Response;
    try {
      response = await fetch(API_URL + encodeURIComponent(userId), {
        headers: { Authorization: `Bearer ${this.secretKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new BadGatewayException(both(
        `RevenueCat est injoignable : ${String(error)}`,
        `RevenueCat is unreachable: ${String(error)}`
      ));
    }
    if (!response.ok) {
      throw new BadGatewayException(both(
        `RevenueCat a refusé la lecture de l’abonnement (${response.status})`,
        `RevenueCat refused to read the subscription (${response.status})`
      ));
    }
    const body = (await response.json()) as { subscriber?: RcSubscriber };
    return storeSubscriptionFrom(body.subscriber, now);
  }
}
