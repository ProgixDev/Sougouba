import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { unwrap, unwrapRpc } from '../db/unwrap.js';
import { SettingsService } from '../loyalty/settings.service.js';
import { MailService } from '../mail/mail.service.js';
import { freePeriodEndingMail } from '../notifications/messages.js';
import { NotifyService } from '../notifications/notify.service.js';
import {
  freeRemindersDue,
  offlineAfterFree,
  subscriptionStanding,
  type SubscriptionFacts,
  type SubscriptionRule,
  type SubscriptionStanding,
} from './subscription-standing.js';

/** The two statuses this service moves a shop between. It never reads or writes any other. */
type ShopStatus = 'approved' | 'subscription_hold';

interface Shop {
  id: string;
  status: ShopStatus;
}

/** What a pass over one shop did to it. */
export type EnforcementOutcome = 'held' | 'released' | 'unchanged';

export interface EnforcementResult {
  outcome: EnforcementOutcome;
  /** Where the shop's subscription stands under the rule in force — what `outcome` was decided on. */
  standing: SubscriptionStanding;
  /** Whether the subscription is required to sell right now. */
  required: boolean;
}

/** PostgREST returns at most this many rows per request. */
const PAGE = 1000;

/** What the rule reads about a shop, and how many of its free period's reminders it has been sent. */
type ShopFacts = SubscriptionFacts & { freeReminders: number };

/**
 * The hours, on Montréal's clock, between which a reminder is sent. A free
 * period ends at midnight, so each reminder falls due at midnight too — and a
 * phone that buzzes then is a reminder resented rather than read.
 */
const REMINDER_HOURS = { from: 9, to: 20 };

const montrealHour = (now: Date): number =>
  Number(new Intl.DateTimeFormat('en-CA', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Montreal' }).format(now));

/**
 * The monthly subscription, enforced (CDC addendum v1.1, §05).
 *
 * When an administrator requires the subscription, an approved shop sells only
 * while its subscription is in order (`subscriptionStanding` is the rule). A
 * shop that is not is moved to `subscription_hold`: it leaves the catalogue and
 * takes no new order, because every customer-facing read asks for `approved`.
 * Orders already placed are carried through, and what the shop earned is still
 * paid. The moment the subscription is in order again, the shop is moved back.
 *
 * **Only `approved` ⇄ `subscription_hold`, ever.** A pending, rejected or
 * suspended shop is an administrator's business and is never touched — the
 * database function behind `settle` refuses to, whatever it is asked.
 *
 * A shop is looked at whenever something that could change the answer happens:
 * Stripe reports on its subscription, the merchant opens their subscription
 * screen, an administrator approves or reinstates it, or changes the rule.
 * `sweep` goes over every shop for the one thing that happens on its own —
 * time running out on a grace period or on a free period — and to heal
 * anything a missed event left behind.
 *
 * **The free period.** A shop is given a first stretch of selling before it is
 * asked to pay: from its approval, or from the day the subscription became
 * required for a shop already live then (the database grants both, see
 * migration `0066`). While it runs the shop is in order whatever its
 * subscription; `sweep` reminds its owner twice before it ends, and takes the
 * shop offline when it does if nothing was subscribed.
 */
@Injectable()
export class SubscriptionEnforcementService {
  private readonly logger = new Logger(SubscriptionEnforcementService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly settings: SettingsService,
    private readonly notify: NotifyService,
    private readonly config: ConfigService<Env, true>,
    private readonly mail: MailService
  ) {}

  /**
   * The rule as it stands now.
   *
   * Required only when a shop could actually comply: with no fee set there is
   * nothing to subscribe to, and without Stripe there is nowhere to pay it.
   * Requiring it then would take every shop offline with no way back.
   */
  async rule(): Promise<SubscriptionRule> {
    const settings = await this.settings.all();
    return {
      required: settings.subscriptionRequired && this.billable(settings.monthlySubscriptionCad),
      graceDays: settings.subscriptionGraceDays,
      // Only where a payout account can be opened at all: without Stripe on this
      // server no shop could ever comply, and every one would go offline for good.
      payoutRequired: settings.payoutAccountRequired === true && Boolean(this.config.get('STRIPE_SECRET_KEY', { infer: true })),
    };
  }

  /**
   * Put one shop where its subscription says it belongs, and say where that is.
   *
   * A shop this service may not move — pending, rejected, suspended — is left
   * alone and still gets its standing back: its owner's screen shows it.
   *
   * `silent` moves it without telling the merchant — for a caller about to
   * send a message of its own that says the same thing (an approval).
   */
  async apply(vendorId: string, opts: { silent?: boolean } = {}): Promise<EnforcementResult> {
    const [rule, shop, facts] = await Promise.all([this.rule(), this.shop(vendorId), this.factsOf(vendorId)]);
    const standing = subscriptionStanding(rule, facts, new Date());
    const outcome = shop
      ? await this.settle(shop, rule, standing, { ...opts, afterFreePeriod: freePeriodOver(facts, standing) })
      : 'unchanged';
    return { outcome, standing, required: rule.required };
  }

  /**
   * Every shop. Safe to run as often as anyone likes, and from two places at
   * once: a shop already where it belongs is not written to, and the database
   * moves a shop once whoever asks.
   */
  async sweep(): Promise<{ held: number; released: number }> {
    const rule = await this.rule();
    // With both rules off there is nobody to take offline: only shops still
    // held need a look, to be brought back.
    const enforcing = rule.required || rule.payoutRequired === true;
    const [shops, facts] = await Promise.all([
      this.shops(enforcing ? ['approved', 'subscription_hold'] : ['subscription_hold']),
      enforcing ? this.facts() : Promise.resolve(new Map<string, ShopFacts>()),
    ]);

    const now = new Date();
    const moved = { held: 0, released: 0 };
    for (const shop of shops) {
      try {
        const known = facts.get(shop.id) ?? null;
        const standing = subscriptionStanding(rule, known, now);
        const outcome = await this.settle(shop, rule, standing, { afterFreePeriod: freePeriodOver(known, standing) });
        if (outcome !== 'unchanged') moved[outcome] += 1;
        // Selling on its free period alone: say so before it runs out.
        if (known && standing.free) await this.remind(shop.id, known, now);
      } catch (error) {
        // One shop that could not be moved must not leave the others where they are.
        this.logger.error(`Subscription pass: shop ${shop.id} could not be settled: ${String(error)}`);
      }
    }
    if (moved.held || moved.released) {
      this.logger.log(`Subscription pass: ${moved.held} shop(s) taken offline, ${moved.released} brought back`);
    }
    return moved;
  }

  /**
   * The subscription has just become required: tell every shop that now sells
   * on a free period until when. Returns how many were told.
   *
   * Called once, by whoever switched the rule on. The reminders a week and two
   * days before the end are `sweep`'s; this is the first word — a merchant
   * should not learn that a fee became mandatory from a countdown.
   */
  async announce(): Promise<number> {
    const rule = await this.rule();
    if (!rule.required) return 0;
    const [shops, facts] = await Promise.all([this.shops(['approved']), this.facts()]);
    const now = new Date();
    let told = 0;
    for (const shop of shops) {
      const standing = subscriptionStanding(rule, facts.get(shop.id) ?? null, now);
      if (!standing.free || !standing.offlineAt) continue;
      await this.notify.subscriptionNowRequired(shop.id, standing.offlineAt, offlineAfterFree(standing.offlineAt, rule.graceDays));
      told += 1;
    }
    this.logger.log(`Subscription now required: ${told} shop(s) told of their free period`);
    return told;
  }

  /**
   * What requiring the subscription would do, for the administrator about to
   * switch it on: how many shops are live or held, and how many of them have
   * no subscription in order today.
   *
   * `enforceable` is false when requiring it would do nothing at all — no fee
   * is set, or this server cannot reach Stripe.
   */
  async impact(): Promise<{
    shops: number;
    notInOrder: number;
    enforceable: boolean;
    graceDays: number;
    trialDays: number;
    /** Live shops with no active payout account — who requiring one would take offline. */
    withoutPayoutAccount: number;
    /** False when requiring a payout account would do nothing: this server cannot reach Stripe. */
    payoutEnforceable: boolean;
  }> {
    const [settings, rule, shops, facts] = await Promise.all([
      this.settings.all(),
      this.rule(),
      this.shops(['approved', 'subscription_hold']),
      this.facts(),
    ]);
    const now = new Date();
    // The subscription alone, as if required: the payout rule has its own count below.
    const asRequired: SubscriptionRule = { required: true, graceDays: rule.graceDays };
    // Counted without the free period: these are the shops that have paid for
    // nothing, which is what the administrator is asking. Whether they go
    // offline today or after a free period is what `trialDays` says.
    const notInOrder = shops.filter((shop) => {
      const known = facts.get(shop.id);
      return !subscriptionStanding(asRequired, known ? { ...known, freeUntil: null } : null, now).inOrder;
    }).length;
    return {
      shops: shops.length,
      notInOrder,
      enforceable: this.billable(settings.monthlySubscriptionCad),
      graceDays: rule.graceDays,
      // What every live shop is given, from that day, when the rule is switched on.
      trialDays: settings.subscriptionTrialDays,
      withoutPayoutAccount: shops.filter((shop) => !facts.get(shop.id)?.payoutsReady).length,
      payoutEnforceable: Boolean(this.config.get('STRIPE_SECRET_KEY', { infer: true })),
    };
  }

  // ──────────────────────────────────────────────────────────────────────────

  private billable(monthlySubscriptionCad: number): boolean {
    return monthlySubscriptionCad > 0 && Boolean(this.config.get('STRIPE_SECRET_KEY', { infer: true }));
  }

  private async settle(
    shop: Shop,
    rule: SubscriptionRule,
    standing: SubscriptionStanding,
    opts: { silent?: boolean; afterFreePeriod?: boolean } = {}
  ): Promise<EnforcementOutcome> {
    const hold = !standing.inOrder;
    if (hold === (shop.status === 'subscription_hold')) return 'unchanged';

    // What the log says moved it. Coming back is either the payment, or the
    // rule itself being lifted.
    const cause = hold
      ? (standing.cause ?? 'never_subscribed')
      : rule.required || rule.payoutRequired
        ? 'in_order'
        : 'not_required';
    const moved = await unwrapRpc<boolean>(
      this.db.rpc('vendor_subscription_hold', { p_vendor_id: shop.id, p_hold: hold, p_cause: cause })
    );
    // False: the shop was no longer where it was read — an administrator
    // suspended it meanwhile, or another pass got there first.
    if (!moved) return 'unchanged';

    this.logger.log(`Shop ${shop.id} ${hold ? 'taken offline' : 'brought back online'} (subscription: ${cause})`);
    if (!opts.silent) {
      if (hold) await this.notify.shopTakenOffline(shop.id, standing.cause ?? 'never_subscribed', opts.afterFreePeriod === true);
      else await this.notify.shopBackOnline(shop.id);
    }
    return hold ? 'held' : 'released';
  }

  /**
   * Tell a shop on its free period that it is ending — a week ahead, then two
   * days ahead — by push and by email.
   *
   * The count of reminders sent is the claim: two passes a moment apart both
   * read the reminder as due, and only the one whose update lands sends it.
   * A reminder that falls due at night waits for the morning.
   */
  private async remind(vendorId: string, facts: ShopFacts, now: Date): Promise<void> {
    const due = freeRemindersDue(facts.freeUntil, now);
    if (due <= facts.freeReminders || !facts.freeUntil) return;
    const hour = montrealHour(now);
    if (hour < REMINDER_HOURS.from || hour >= REMINDER_HOURS.to) return;

    const { data, error } = await this.db
      .from('merchant_subscriptions')
      .update({ free_reminders: due })
      .eq('vendor_id', vendorId)
      .lt('free_reminders', due)
      .select('vendor_id');
    if (error) {
      this.logger.error(`Could not record the free-period reminder of shop ${vendorId}: ${error.code} ${error.message}`);
      return;
    }
    if (!data?.length) return;

    this.logger.log(`Shop ${vendorId} reminded that its free period ends on ${facts.freeUntil} (reminder ${due})`);
    const { subscriptionGraceDays } = await this.settings.all();
    const offlineOn = offlineAfterFree(facts.freeUntil, subscriptionGraceDays);
    await this.notify.freePeriodEnding(vendorId, facts.freeUntil, offlineOn);
    await this.mailFreePeriodEnding(vendorId, facts.freeUntil, offlineOn);
  }

  /** The same reminder by email, which is read at a desk where the push is swiped away. Never throws. */
  private async mailFreePeriodEnding(vendorId: string, freeUntil: string, offlineOn: string): Promise<void> {
    try {
      const [vendor, settings] = await Promise.all([
        unwrap<{ name: string; ownerId: string } | null>(
          this.db.from('vendors').select('name, ownerId:owner_id').eq('id', vendorId).maybeSingle()
        ),
        this.settings.all(),
      ]);
      if (!vendor) return;
      const { data } = await this.db.auth.admin.getUserById(vendor.ownerId);
      const to = data?.user?.email;
      if (!to) return;
      await this.mail.send({
        to,
        ...freePeriodEndingMail({
          shop: vendor.name,
          freeUntil,
          priceCad: settings.monthlySubscriptionCad,
          offlineOn,
        }),
      });
    } catch (error) {
      this.logger.warn(`Free-period reminder email for shop ${vendorId} not sent: ${String(error)}`);
    }
  }

  /** The shop, if it is one this service may move. */
  private shop(vendorId: string): Promise<Shop | null> {
    return unwrap<Shop | null>(
      this.db.from('vendors').select('id, status').eq('id', vendorId).in('status', ['approved', 'subscription_hold']).maybeSingle()
    );
  }

  private async shops(statuses: ShopStatus[]): Promise<Shop[]> {
    const all: Shop[] = [];
    for (let from = 0; ; from += PAGE) {
      const page = await unwrap<Shop[]>(
        this.db
          .from('vendors')
          .select('id, status')
          .in('status', statuses)
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1)
      );
      all.push(...page);
      if (page.length < PAGE) return all;
    }
  }

  private async factsOf(vendorId: string): Promise<ShopFacts | null> {
    // `*`, like `SubscriptionsService`: a database `0062` or `0066` has not
    // reached lacks `past_due_since` or `free_until`, and naming one would
    // fail the read.
    const row = await unwrap<FactsRow | null>(
      this.db.from('merchant_subscriptions').select('*').eq('vendor_id', vendorId).maybeSingle()
    );
    return row ? toFacts(row) : null;
  }

  private async facts(): Promise<Map<string, ShopFacts>> {
    const byVendor = new Map<string, ShopFacts>();
    for (let from = 0; ; from += PAGE) {
      const page = await unwrap<FactsRow[]>(
        this.db
          .from('merchant_subscriptions')
          .select('*')
          .order('vendor_id', { ascending: true })
          .range(from, from + PAGE - 1)
      );
      for (const row of page) byVendor.set(row.vendor_id, toFacts(row));
      if (page.length < PAGE) return byVendor;
    }
  }
}

interface FactsRow {
  vendor_id: string;
  status: SubscriptionFacts['status'];
  past_due_since?: string | null;
  free_until?: string | null;
  free_reminders?: number | null;
  payouts_ready?: boolean | null;
}

/** The shop had a free period and it has run out — what its owner is told differs from a shop that never had one. */
const freePeriodOver = (facts: SubscriptionFacts | null, standing: SubscriptionStanding): boolean =>
  Boolean(facts?.freeUntil) && !standing.free;

const toFacts = (row: FactsRow): ShopFacts => ({
  status: row.status,
  pastDueSince: row.past_due_since ?? null,
  freeUntil: row.free_until ?? null,
  freeReminders: row.free_reminders ?? 0,
  payoutsReady: row.payouts_ready === true,
});
