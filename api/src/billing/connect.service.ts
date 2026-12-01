import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';

import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { unwrap, unwrapVoid } from '../db/unwrap.js';
import { SettingsService } from '../loyalty/settings.service.js';
import { PaymentsService } from '../orders/payments.service.js';
import { SubscriptionEnforcementService } from './subscription-enforcement.service.js';
import { both } from '../common/i18n/bilingual.js';

/**
 * Stripe Connect onboarding, for merchants and couriers alike.
 *
 * **The reason both go through one service**: neither this database nor this
 * API ever holds a bank account number. The mobile app's courier signup collects
 * a transit and account number as plain validated strings
 * (`lib/validation/courier.ts`'s `courierPayoutSchema`), which the plan flags as
 * unencrypted PII with no verification behind it — and which `applyCourierSchema`
 * already refuses to accept. Stripe collects those details on its own hosted
 * onboarding page; what comes back here is an account id and a status.
 *
 * Every method needs a live Stripe key. Without one they surface the same
 * honest 503 `GeoService` and the webhook do, rather than pretending an account
 * was created.
 *
 * **A payout account can be required** (`platform_settings.payout_account_required`):
 * a shop then sells, and a courier goes on shift, only once Stripe will pay
 * them. Otherwise the platform takes money it has no way to pay out. Stripe is
 * the one that knows whether an account is active, and nothing here is told
 * when that changes — so each time Stripe is asked, the answer is written down
 * (`merchant_subscriptions.payouts_ready`, `courier_payouts.status`) for the
 * places that cannot ask: the hourly pass over every shop, and a courier's
 * switch. The merchant's own read is also what brings their shop online: it
 * is the read that follows finishing Stripe's form.
 */
@Injectable()
export class ConnectService {
  private readonly logger = new Logger(ConnectService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly payments: PaymentsService,
    private readonly settings: SettingsService,
    private readonly enforcement: SubscriptionEnforcementService
  ) {}

  /** True while a payout account is required to sell or to deliver. False when the setting cannot be read. */
  private async required(): Promise<boolean> {
    try {
      return (await this.settings.all()).payoutAccountRequired === true;
    } catch {
      return false;
    }
  }

  /**
   * The account's sign-in email. Stripe refuses a recipient account without a
   * contact email, and it is the address Stripe writes to about the payouts.
   */
  private async emailOf(userId: string): Promise<string> {
    const { data } = await this.db.auth.admin.getUserById(userId);
    const email = data?.user?.email;
    if (!email) throw new ConflictException(both(
      'Ajoutez une adresse courriel à votre compte pour configurer les versements',
      'Add an email address to your account to set up payouts'
    ));
    return email;
  }

  // ── merchants ─────────────────────────────────────────────────────────────

  /**
   * Start (or resume) a merchant's Connect onboarding.
   *
   * Resumable on purpose: Stripe's onboarding is several screens of legal and
   * banking detail, and people abandon it halfway. The account id is stored on
   * first creation so a second call continues the same account rather than
   * opening a fresh one and stranding the first.
   */
  async onboardVendor(userId: string, returnUrl: string, refreshUrl: string) {
    const vendor = await unwrap<{ id: string; name: string; status: string } | null>(
      this.db.from('vendors').select('id, name, status').eq('owner_id', userId).maybeSingle()
    );
    if (!vendor) throw new NotFoundException(both('Ce compte n’a pas de boutique', 'This account has no shop'));
    // An unapproved shop cannot take money, so there is nothing for a Connect
    // account to receive — and creating one would leave a real Stripe account
    // attached to a file that may yet be rejected. A shop offline for its
    // subscription was approved, and is still owed what it sold.
    if (vendor.status !== 'approved' && vendor.status !== 'subscription_hold') {
      throw new ConflictException(both(
        'Votre boutique doit être approuvée avant la configuration des paiements',
        'Your shop must be approved before payments can be set up'
      ));
    }

    const existing = await unwrap<{ stripe_connect_account_id: string | null } | null>(
      this.db.from('merchant_subscriptions').select('*').eq('vendor_id', vendor.id).maybeSingle()
    );

    const accountId =
      existing?.stripe_connect_account_id ??
      (await this.payments.createConnectAccount({
        kind: 'vendor',
        id: vendor.id,
        name: vendor.name,
        email: await this.emailOf(userId),
      }));

    if (!existing) {
      // `status` is deliberately left at its `inactive` default. It tracks the
      // **subscription** — the 70 $/month — and a Connect account is a separate
      // thing: one is how the merchant gets paid, the other is what they pay.
      // A merchant can finish Connect onboarding and still owe a subscription,
      // and writing "onboarding" into this column would conflate two states
      // that come apart in practice.
      await unwrap(
        this.db.from('merchant_subscriptions').insert({
          vendor_id: vendor.id,
          stripe_connect_account_id: accountId,
        })
      );
    } else if (!existing.stripe_connect_account_id) {
      await unwrap(
        this.db
          .from('merchant_subscriptions')
          .update({ stripe_connect_account_id: accountId })
          .eq('vendor_id', vendor.id)
      );
    }

    const url = await this.payments.createAccountLink(accountId, returnUrl, refreshUrl);
    return { accountId, url };
  }

  /**
   * Whether Stripe will actually pay this merchant yet.
   *
   * Asked of Stripe rather than read from our own row: `charges_enabled` and
   * `payouts_enabled` flip when Stripe finishes its own verification, which
   * happens without telling us unless a webhook is wired. The stored status is
   * a cache for display; this is the truth.
   */
  async vendorStatus(userId: string) {
    const vendor = await unwrap<{ id: string } | null>(
      this.db.from('vendors').select('id').eq('owner_id', userId).maybeSingle()
    );
    if (!vendor) throw new NotFoundException(both('Ce compte n’a pas de boutique', 'This account has no shop'));

    const row = await unwrap<{ stripe_connect_account_id: string | null; status: string; payouts_ready?: boolean | null } | null>(
      this.db.from('merchant_subscriptions').select('*').eq('vendor_id', vendor.id).maybeSingle()
    );
    const required = await this.required();
    if (!row?.stripe_connect_account_id) {
      return { onboarded: false, chargesEnabled: false, payoutsEnabled: false, status: 'not_started' as const, required };
    }

    const live = await this.payments.getConnectAccount(row.stripe_connect_account_id);
    // Written down, and the shop put where it now belongs: this is the read
    // that follows Stripe's form, and a shop whose account just became active
    // is online before its owner has left the screen.
    if (await this.rememberVendor(vendor.id, row.payouts_ready === true, live.payoutsEnabled)) {
      await this.enforcement.apply(vendor.id).catch((error: unknown) => {
        this.logger.warn(`Shop ${vendor.id} could not be settled after its payout account changed: ${String(error)}`);
      });
    }
    return {
      onboarded: live.detailsSubmitted,
      chargesEnabled: live.chargesEnabled,
      payoutsEnabled: live.payoutsEnabled,
      status: row.status,
      accountId: row.stripe_connect_account_id,
      required,
    };
  }

  /**
   * Write down whether Stripe will pay this shop, when that is not what was
   * written. Returns whether it changed. Never throws: a database that
   * migration `0067` has not reached has no such column, and the status the
   * merchant asked for must still be answered.
   */
  private async rememberVendor(vendorId: string, was: boolean, ready: boolean): Promise<boolean> {
    if (was === ready) return false;
    try {
      await unwrapVoid(
        this.db
          .from('merchant_subscriptions')
          .update({ payouts_ready: ready, updated_at: new Date().toISOString() })
          .eq('vendor_id', vendorId)
      );
      return true;
    } catch (error) {
      this.logger.warn(`Could not record the payout account of shop ${vendorId} as ${ready ? 'active' : 'not active'}: ${String(error)}`);
      return false;
    }
  }

  /**
   * Ask Stripe about every shop that has an account, and write the answers
   * down. For the moments the written answers are about to be acted on for
   * everyone at once: before an administrator is told how many shops requiring
   * a payout account would take offline, and when they require it.
   *
   * One shop that Stripe cannot answer for keeps what was written for it.
   * Shops are not moved here — the pass that follows does that.
   */
  async refreshVendorReadiness(): Promise<{ asked: number; changed: number }> {
    if (!this.payments.isConfigured) return { asked: 0, changed: 0 };
    const rows = await unwrap<{ vendor_id: string; stripe_connect_account_id: string | null; payouts_ready?: boolean | null }[]>(
      this.db.from('merchant_subscriptions').select('*').not('stripe_connect_account_id', 'is', null)
    );
    let changed = 0;
    for (const row of rows) {
      if (!row.stripe_connect_account_id) continue;
      try {
        const live = await this.payments.getConnectAccount(row.stripe_connect_account_id);
        if (await this.rememberVendor(row.vendor_id, row.payouts_ready === true, live.payoutsEnabled)) changed += 1;
      } catch (error) {
        this.logger.warn(`Stripe could not be asked about shop ${row.vendor_id}: ${String(error)}`);
      }
    }
    return { asked: rows.length, changed };
  }

  /**
   * Where a shop's Stripe account stands, for the back office — one word,
   * asked of Stripe like `vendorStatus`.
   *
   * - `not_started` — the shop has never opened Stripe's form;
   * - `onboarding` — it opened the form and has not finished it;
   * - `review` — the form is done and Stripe is still verifying;
   * - `active` — Stripe will pay the Friday transfer to its bank;
   * - `unavailable` — Stripe could not be asked. Said as such rather than
   *   guessed: on a shop's file, "not linked" and "we do not know" are
   *   different things.
   */
  async vendorPayoutState(vendorId: string): Promise<{ state: 'not_started' | 'onboarding' | 'review' | 'active' | 'unavailable' }> {
    const row = await unwrap<{ stripe_connect_account_id: string | null; payouts_ready?: boolean | null } | null>(
      this.db.from('merchant_subscriptions').select('*').eq('vendor_id', vendorId).maybeSingle()
    );
    if (!row?.stripe_connect_account_id) return { state: 'not_started' };
    if (!this.payments.isConfigured) return { state: 'unavailable' };

    try {
      const live = await this.payments.getConnectAccount(row.stripe_connect_account_id);
      // Written down, not acted on: opening a shop's file must not move the shop it shows. The next pass does.
      await this.rememberVendor(vendorId, row.payouts_ready === true, live.payoutsEnabled);
      return { state: live.payoutsEnabled ? 'active' : live.detailsSubmitted ? 'review' : 'onboarding' };
    } catch {
      return { state: 'unavailable' };
    }
  }

  // ── couriers ──────────────────────────────────────────────────────────────

  /** The courier half, same shape — and the reason no bank detail is stored here. */
  async onboardCourier(userId: string, returnUrl: string, refreshUrl: string) {
    const courier = await unwrap<{ id: string; fullName: string; status: string } | null>(
      this.db.from('couriers').select('id, fullName:full_name, status').eq('user_id', userId).maybeSingle()
    );
    if (!courier) throw new NotFoundException(both('Ce compte n’a pas de dossier livreur', 'This account has no courier file'));
    if (courier.status !== 'approved') {
      throw new ConflictException(both(
        'Votre dossier doit être approuvé avant la configuration des paiements',
        'Your file must be approved before payments can be set up'
      ));
    }

    const existing = await unwrap<{ stripe_connect_account_id: string | null } | null>(
      this.db.from('courier_payouts').select('*').eq('courier_id', courier.id).maybeSingle()
    );

    const accountId =
      existing?.stripe_connect_account_id ??
      (await this.payments.createConnectAccount({
        kind: 'courier',
        id: courier.id,
        name: courier.fullName,
        email: await this.emailOf(userId),
      }));

    if (!existing) {
      await unwrap(
        this.db.from('courier_payouts').insert({
          courier_id: courier.id,
          stripe_connect_account_id: accountId,
          status: 'onboarding',
        })
      );
    } else if (!existing.stripe_connect_account_id) {
      await unwrap(
        this.db
          .from('courier_payouts')
          .update({ stripe_connect_account_id: accountId, updated_at: new Date().toISOString() })
          .eq('courier_id', courier.id)
      );
    }

    const url = await this.payments.createAccountLink(accountId, returnUrl, refreshUrl);
    return { accountId, url };
  }

  async courierStatus(userId: string) {
    const courier = await unwrap<{ id: string } | null>(
      this.db.from('couriers').select('id').eq('user_id', userId).maybeSingle()
    );
    if (!courier) throw new NotFoundException(both('Ce compte n’a pas de dossier livreur', 'This account has no courier file'));

    const row = await unwrap<{ stripe_connect_account_id: string | null; status: string } | null>(
      this.db.from('courier_payouts').select('*').eq('courier_id', courier.id).maybeSingle()
    );
    const required = await this.required();
    if (!row?.stripe_connect_account_id) {
      return { onboarded: false, chargesEnabled: false, payoutsEnabled: false, status: 'not_started' as const, required };
    }

    const live = await this.payments.getConnectAccount(row.stripe_connect_account_id);
    // Written down for the courier's switch, which cannot ask Stripe itself
    // (`CouriersService.setShift`): `active` is what lets a courier go on shift
    // while a payout account is required.
    const status = live.payoutsEnabled ? 'active' : live.detailsSubmitted ? 'review' : 'onboarding';
    if (status !== row.status) {
      await unwrapVoid(
        this.db.from('courier_payouts').update({ status, updated_at: new Date().toISOString() }).eq('courier_id', courier.id)
      ).catch((error: unknown) => {
        this.logger.warn(`Could not record the payout account of courier ${courier.id} as ${status}: ${String(error)}`);
      });
    }
    return {
      onboarded: live.detailsSubmitted,
      chargesEnabled: live.chargesEnabled,
      payoutsEnabled: live.payoutsEnabled,
      status,
      accountId: row.stripe_connect_account_id,
      required,
    };
  }
}
