import { ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type Stripe from 'stripe';

import type { Db, Tables } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { unwrap, unwrapVoid } from '../db/unwrap.js';
import { SettingsService } from '../loyalty/settings.service.js';
import { NotifyService } from '../notifications/notify.service.js';
import { PaymentsService, type BillingSubscription } from '../orders/payments.service.js';
import { SubscriptionEnforcementService, type EnforcementResult } from './subscription-enforcement.service.js';
import { firstChargeAt } from './subscription-standing.js';
import { both } from '../common/i18n/bilingual.js';

export type SubscriptionStatus = Tables<'merchant_subscriptions'>['status'];

/** What the merchant's screens, and the back office, are told about a shop's subscription. */
export interface MerchantSubscription {
  status: SubscriptionStatus;
  /** What this shop pays each month once subscribed — or, before that, what subscribing costs today. */
  priceCad: number;
  /** When the month already paid for ends: the next charge, or the last day of a cancelled subscription. */
  currentPeriodEnd: string | null;
  /** Set once the merchant has cancelled; the subscription runs until then. */
  cancelAt: string | null;
  /** False when this deploy cannot reach Stripe: there is nothing to subscribe with. */
  available: boolean;
  /** True while a shop must be subscribed to sell — an administrator's setting. */
  required: boolean;
  /** True while this shop is offline because of its subscription. */
  offline: boolean;
  /**
   * When the shop goes offline unless it acts: the end of the grace after a
   * failed renewal, or of the free period for a shop that has not subscribed.
   */
  offlineAt: string | null;
  /**
   * The end of the shop's free period, while it is still running and the shop
   * has not subscribed. Null otherwise — a subscribed shop reads its first
   * charge off `currentPeriodEnd`.
   */
  freeUntil: string | null;
  /**
   * When the card would first be charged if the shop subscribed now: never
   * before its free period ends. Null when it would be charged at once, and
   * for a shop already subscribed.
   */
  firstChargeAt: string | null;
  /** True for a shop that had a free period, now over — what its pay screen opens on. */
  freeEnded: boolean;
  /**
   * Why the shop is offline, when it is: `no_payout_account` is the one the
   * subscription cannot fix — the shop has to set up its payouts. Null while
   * the shop is online.
   */
  offlineCause: 'never_subscribed' | 'past_due' | 'canceled' | 'no_payout_account' | null;
}

type Row = Pick<
  Tables<'merchant_subscriptions'>,
  'vendor_id' | 'status' | 'stripe_customer_id' | 'stripe_subscription_id' | 'current_period_end' | 'cancel_at' | 'price_cad'
> & { past_due_since?: string | null; free_until?: string | null };

/** The shop statuses a merchant can subscribe from: selling, or offline until they do. */
const CAN_SUBSCRIBE = ['approved', 'subscription_hold'];

/**
 * `*` rather than the column list above, on purpose: against a database that
 * `0052` has not reached, naming `cancel_at` would fail the read and take the
 * merchant's profile screen with it. This way the shop just reads as not subscribed.
 */
const ROW = '*';

/**
 * Stripe's eight subscription states, as the four this app tells a merchant.
 *
 * `trialing` is paid-up as far as the shop is concerned. `unpaid` is where
 * `past_due` ends up once Stripe stops retrying — still "a payment is owed",
 * not "never subscribed". `incomplete` is a checkout whose first payment has
 * not gone through: nothing was bought yet.
 */
export function localStatus(status: Stripe.Subscription.Status): SubscriptionStatus {
  switch (status) {
    case 'active':
    case 'trialing':
      return 'active';
    case 'past_due':
    case 'unpaid':
      return 'past_due';
    case 'canceled':
    case 'incomplete_expired':
      return 'canceled';
    default:
      return 'inactive';
  }
}

/**
 * The merchant's monthly subscription (CDC addendum v1.1, §05): 70 $/month,
 * owed on top of the 12 % commission — the two are cumulative, not a choice.
 *
 * **Stripe Billing does the billing.** It charges the card each month, retries
 * a failed payment, emails the invoice and the receipt. This service starts
 * the subscription (Stripe's hosted checkout), hands the merchant to Stripe's
 * portal to manage it, and keeps a copy of where it stands.
 *
 * **The copy is refreshed from Stripe, never computed.** Both a webhook and the
 * merchant opening their screen end in `sync`, which asks Stripe for the
 * customer's subscription and writes what it says. So an event that arrives
 * late, twice or out of order cannot leave the copy wrong — it only causes one
 * more read of the truth.
 *
 * **Whether an unpaid subscription stops a shop from selling is not decided
 * here.** This service records where the subscription stands; every time it
 * does, it hands the shop to `SubscriptionEnforcementService`, which applies
 * the administrator's rule — offline when the subscription is required and
 * not in order, back online the moment it is.
 */
@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly payments: PaymentsService,
    private readonly settings: SettingsService,
    private readonly notify: NotifyService,
    private readonly enforcement: SubscriptionEnforcementService
  ) {}

  // ── the merchant ──────────────────────────────────────────────────────────

  /** Where the caller's shop stands, re-read from Stripe when it has ever started a subscription. */
  async statusFor(userId: string): Promise<MerchantSubscription> {
    const vendor = await this.vendorOf(userId);
    return this.view(vendor);
  }

  /**
   * A link to Stripe's hosted checkout, where the merchant enters a card and
   * the subscription starts.
   *
   * Refused for a shop that is not approved — it cannot sell yet, so there is
   * nothing to bill for — and for one already subscribed, which would otherwise
   * be charged twice a month. A shop offline for its subscription is exactly
   * who this is for.
   */
  async startCheckout(userId: string, urls: { successUrl: string; cancelUrl: string }): Promise<{ url: string }> {
    this.assertConfigured();
    const vendor = await this.vendorOf(userId);
    if (!CAN_SUBSCRIBE.includes(vendor.status)) {
      throw new ConflictException(both(
        'Votre boutique doit être approuvée avant de souscrire l’abonnement',
        'Your shop must be approved before subscribing'
      ));
    }

    const { monthlySubscriptionCad } = await this.settings.all();
    if (!(monthlySubscriptionCad > 0)) {
      throw new ConflictException(both('Aucun abonnement n’est exigé pour le moment', 'No subscription is required for now'));
    }

    const customerId = await this.customerFor(vendor, userId);
    const current = await this.sync(customerId);
    if (current && (current.status === 'active' || current.status === 'past_due')) {
      throw new ConflictException(both(
        'Votre boutique est déjà abonnée. Gérez l’abonnement plutôt que d’en ouvrir un second.',
        'Your shop is already subscribed. Manage the subscription rather than opening a second one.'
      ));
    }

    const priceId = await this.payments.subscriptionPrice(monthlySubscriptionCad);
    // A shop still on its free period enters its card now and is charged when
    // the period ends: subscribing early costs it none of its free days.
    const row = await this.row(vendor.id);
    const url = await this.payments.createSubscriptionCheckout({
      customerId,
      priceId,
      vendorId: vendor.id,
      firstChargeAt: firstChargeAt(row?.free_until, new Date()),
      ...urls,
    });
    return { url };
  }

  /** A link to Stripe's portal: change the card, read the invoices, cancel. */
  async openPortal(userId: string, returnUrl: string): Promise<{ url: string }> {
    this.assertConfigured();
    const vendor = await this.vendorOf(userId);
    const row = await this.row(vendor.id);
    if (!row?.stripe_customer_id) {
      throw new ConflictException(both('Aucun abonnement à gérer : souscrivez-le d’abord', 'No subscription to manage: subscribe first'));
    }
    return { url: await this.payments.createBillingPortal(row.stripe_customer_id, returnUrl) };
  }

  // ── Stripe's callbacks ────────────────────────────────────────────────────

  /**
   * Something happened to a Stripe customer — a subscription started, renewed,
   * failed to renew, was cancelled. Whatever it was, the answer is the same:
   * read where their subscription stands now and write it down.
   *
   * A customer id this database has never stored is not an error. Shoppers pay
   * through Stripe too, and an event about one of them simply is not ours.
   */
  async onCustomerEvent(customerId: string): Promise<void> {
    const row = await unwrap<Row | null>(
      this.db.from('merchant_subscriptions').select(ROW).eq('stripe_customer_id', customerId).maybeSingle()
    );
    if (!row) return;

    const before = row.status;
    const after = await this.sync(customerId);
    // Paid, failed, ended: whichever it was, the shop goes where it now belongs.
    const { outcome, standing } = await this.enforcement.apply(row.vendor_id);

    // Told once, as the subscription *becomes* overdue — not again on each of
    // Stripe's retries, which arrive as further events with the same standing.
    // And not when that failure took the shop offline: it was just told so.
    if (after?.status === 'past_due' && before !== 'past_due' && outcome !== 'held') {
      await this.notify.subscriptionPaymentFailed(row.vendor_id, standing.offlineAt);
    }
  }

  /**
   * The shop's account is being deleted: stop charging its card.
   *
   * Never throws. An account deletion that failed because Stripe was briefly
   * unreachable would leave the person unable to leave; a subscription left
   * running is recoverable by hand, and the log line says exactly which one.
   */
  async cancelForVendor(vendorId: string): Promise<void> {
    const row = await this.row(vendorId).catch(() => null);
    if (!row?.stripe_subscription_id || row.status === 'canceled' || row.status === 'inactive') return;
    try {
      await this.payments.cancelSubscription(row.stripe_subscription_id);
      await unwrapVoid(
        this.db
          .from('merchant_subscriptions')
          .update({ status: 'canceled', cancel_at: null, updated_at: new Date().toISOString() })
          .eq('vendor_id', vendorId)
      );
    } catch (error) {
      this.logger.error(
        `Vendor ${vendorId} was deleted but its subscription ${row.stripe_subscription_id} could NOT be cancelled: ${String(error)}. CANCEL IT IN STRIPE BY HAND.`
      );
    }
  }

  // ──────────────────────────────────────────────────────────────────────────

  private assertConfigured(): void {
    if (!this.payments.isConfigured) {
      throw new ServiceUnavailableException(both(
        'Stripe n’est pas configuré sur ce serveur : l’abonnement est indisponible',
        'Stripe is not configured on this server: the subscription is unavailable'
      ));
    }
  }

  private async vendorOf(userId: string): Promise<{ id: string; name: string; status: string }> {
    const vendor = await unwrap<{ id: string; name: string; status: string } | null>(
      this.db.from('vendors').select('id, name, status').eq('owner_id', userId).maybeSingle()
    );
    if (!vendor) throw new NotFoundException(both('Ce compte n’a pas de boutique', 'This account has no shop'));
    return vendor;
  }

  private row(vendorId: string): Promise<Row | null> {
    return unwrap<Row | null>(this.db.from('merchant_subscriptions').select(ROW).eq('vendor_id', vendorId).maybeSingle());
  }

  /** The shop's standing: Stripe's answer if it can be had, the recorded one if not. */
  private async view(vendor: { id: string; status: string }): Promise<MerchantSubscription> {
    const [row, { monthlySubscriptionCad }] = await Promise.all([this.row(vendor.id), this.settings.all()]);
    if (row?.stripe_customer_id && this.payments.isConfigured) {
      // A screen that fails because Stripe hiccupped is worse than one that shows
      // what was true a moment ago.
      await this.sync(row.stripe_customer_id).catch((error: unknown) => {
        this.logger.warn(`Subscription of vendor ${vendor.id} not refreshed from Stripe: ${String(error)}`);
      });
    }

    // This screen is where a merchant lands after paying. Whatever the read
    // above found, the shop is put where it belongs now — a shop that just
    // paid is back online before its owner has left the page.
    const enforced = await this.enforcement.apply(vendor.id);
    return this.toView(await this.row(vendor.id), monthlySubscriptionCad, vendor.status, enforced);
  }

  private toView(
    row: Row | null,
    monthlySubscriptionCad: number,
    shopStatus: string,
    enforced: EnforcementResult
  ): MerchantSubscription {
    const subscribed = row !== null && row.status !== 'inactive';
    // Paying, or owing: the free period no longer says anything about this shop's next charge.
    const billed = row?.status === 'active' || row?.status === 'past_due';
    const now = new Date();
    const freeUntil = row?.free_until && new Date(row.free_until).getTime() > now.getTime() ? row.free_until : null;
    return {
      status: row?.status ?? 'inactive',
      // A subscribed shop is shown the price it is actually billed, which may
      // be an older one than today's setting.
      priceCad: subscribed && row.price_cad != null ? Number(row.price_cad) : monthlySubscriptionCad,
      currentPeriodEnd: subscribed ? row.current_period_end : null,
      cancelAt: subscribed ? (row.cancel_at ?? null) : null,
      available: this.payments.isConfigured,
      required: enforced.required,
      // Where the shop is after `apply`, which may just have moved it.
      offline: enforced.outcome === 'unchanged' ? shopStatus === 'subscription_hold' : enforced.outcome === 'held',
      offlineAt: enforced.standing.offlineAt,
      freeUntil: billed ? null : freeUntil,
      firstChargeAt: billed ? null : firstChargeAt(freeUntil, now),
      freeEnded: Boolean(row?.free_until) && freeUntil === null,
      offlineCause: enforced.standing.inOrder ? null : enforced.standing.cause,
    };
  }

  /**
   * The shop's Stripe customer, created the first time it is needed.
   *
   * `ConnectService` may already have made this shop's row (it keeps the
   * Connect account in the same table), so the customer id is *added* to a row
   * that exists and a row is made when none does. The `is null` guard is what
   * keeps a double tap from replacing one customer with another.
   */
  private async customerFor(vendor: { id: string; name: string }, userId: string): Promise<string> {
    const existing = await this.row(vendor.id);
    if (existing?.stripe_customer_id) return existing.stripe_customer_id;

    const { data } = await this.db.auth.admin.getUserById(userId);
    const email = data?.user?.email;
    if (!email) throw new ConflictException(both(
      'Ajoutez une adresse courriel à votre compte pour souscrire l’abonnement',
      'Add an email address to your account to subscribe'
    ));

    const customerId = await this.payments.createBillingCustomer({ vendorId: vendor.id, name: vendor.name, email });

    if (existing) {
      await unwrapVoid(
        this.db
          .from('merchant_subscriptions')
          .update({ stripe_customer_id: customerId, updated_at: new Date().toISOString() })
          .eq('vendor_id', vendor.id)
          .is('stripe_customer_id', null)
      );
    } else {
      // Ignored on conflict: a concurrent call made the row first.
      await this.db.from('merchant_subscriptions').insert({ vendor_id: vendor.id, stripe_customer_id: customerId });
    }

    // Whichever write won is the customer this shop has.
    const stored = await this.row(vendor.id);
    return stored?.stripe_customer_id ?? customerId;
  }

  /** Ask Stripe where the customer's subscription stands, and record it. Returns what was recorded. */
  private async sync(customerId: string): Promise<{ status: SubscriptionStatus } | null> {
    const live: BillingSubscription | null = await this.payments.subscriptionOf(customerId);
    const status = live ? localStatus(live.status) : 'inactive';
    const now = new Date().toISOString();

    await unwrapVoid(
      this.db
        .from('merchant_subscriptions')
        .update({
          status,
          stripe_subscription_id: live?.id ?? null,
          current_period_end: live?.currentPeriodEnd ?? null,
          cancel_at: live?.cancelAt ?? null,
          price_cad: live?.priceCad ?? null,
          past_due_since: status === 'past_due' ? await this.pastDueSince(customerId, now) : null,
          updated_at: now,
        })
        .eq('stripe_customer_id', customerId)
    );
    return live ? { status } : null;
  }

  /**
   * When an overdue subscription became overdue: the date already recorded, or
   * now if this is the first time it is seen so.
   *
   * Kept here rather than read from Stripe, whose dates move — an unpaid
   * subscription opens a new billing period every month, and the grace period
   * a shop is given must not start over with each one.
   */
  private async pastDueSince(customerId: string, now: string): Promise<string> {
    const row = await unwrap<Row | null>(
      this.db.from('merchant_subscriptions').select(ROW).eq('stripe_customer_id', customerId).maybeSingle()
    );
    return row?.past_due_since ?? now;
  }
}
