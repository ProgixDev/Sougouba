import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';

import type { Env } from '../config/env.js';
import { isServerless } from '../config/runtime.js';
import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { unwrap } from '../db/unwrap.js';
import { MailService } from '../mail/mail.service.js';
import { payoutsRefusedMail } from '../notifications/messages.js';
import { PaymentsService } from '../orders/payments.service.js';
import { MerchantPayoutsService } from './merchant-payouts.service.js';
import { PayoutsService } from './payouts.service.js';

/** Stripe can send several balance events in a row; one retry answers them all. */
const MIN_GAP_MS = 2 * 60 * 1000;

/**
 * Payouts Stripe refused because the balance was short, sent again as soon as
 * it is not.
 *
 * The weekly run transfers what is owed from the platform's *available*
 * balance, and card payments only become available days after they are made —
 * so a run can find too little. Such a refusal fixes itself once money lands;
 * it used to wait for the next weekly run, a shop going a week unpaid over an
 * hour's shortfall. Two things retry it: Stripe's `balance.available` event
 * (`StripeWebhookController`), the moment money becomes available, and an
 * hourly sweep in case an event never arrives.
 *
 * Only the couriers and shops refused for want of balance are retried — anyone
 * else owed waits for the weekly run — and only those the balance can cover,
 * smallest first: a retry Stripe would refuse again would only add a line of
 * red to the history every hour.
 *
 * ⚠️ The same single-instance caveat as the payout scheduler: two replicas
 * would both retry. The courier transfer's idempotency key and the shop
 * payout's claim keep that from paying twice.
 */
@Injectable()
export class PayoutRetryService {
  private readonly logger = new Logger(PayoutRetryService.name);
  private running = false;
  private lastAt = 0;

  constructor(
    private readonly payouts: PayoutsService,
    private readonly merchantPayouts: MerchantPayoutsService,
    private readonly payments: PaymentsService,
    private readonly mail: MailService,
    @Inject(DB) private readonly db: Db,
    private readonly config: ConfigService<Env, true>
  ) {}

  /** From the webhook: money became available. Never throws — the webhook answers Stripe regardless. */
  onBalanceAvailable(): void {
    void this.retry('balance').catch((error) => this.logger.error(`Payout retry after a balance event failed: ${String(error)}`));
  }

  /** The safety net, in case a balance event never arrives. */
  @Cron(CronExpression.EVERY_HOUR)
  async hourly(): Promise<void> {
    if (isServerless({ VERCEL: this.config.get('VERCEL', { infer: true }), SERVERLESS: this.config.get('SERVERLESS', { infer: true }) })) return;
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    try {
      await this.retry('hourly');
    } catch (error) {
      this.logger.error(`Hourly payout retry failed: ${String(error)}`);
    }
  }

  /** Retries what the balance now covers. Null when another retry is running, or one ran a moment ago. */
  async retry(source: 'balance' | 'hourly'): Promise<{ couriers: number; shops: number } | null> {
    if (this.running) return null;
    if (source === 'balance' && Date.now() - this.lastAt < MIN_GAP_MS) return null;
    if (!this.payments.isConfigured) return null;
    this.running = true;
    this.lastAt = Date.now();
    try {
      const [couriers, shops] = await Promise.all([this.payouts.refusedForFunds(), this.merchantPayouts.refusedForFunds()]);
      if (couriers.length === 0 && shops.length === 0) return { couriers: 0, shops: 0 };

      // What the balance covers, smallest first: a shop owed more than there is
      // waits, and does not stop a courier owed less from being paid.
      let { availableCad } = await this.payments.balanceCad();
      const due = [
        ...couriers.map((c) => ({ kind: 'courier' as const, id: c.courierId, amountCad: c.amountCad })),
        ...shops.map((s) => ({ kind: 'shop' as const, id: s.vendorId, amountCad: s.amountCad })),
      ].sort((a, b) => a.amountCad - b.amountCad);
      const courierIds: string[] = [];
      const vendorIds: string[] = [];
      for (const d of due) {
        if (d.amountCad > availableCad) continue;
        availableCad -= d.amountCad;
        (d.kind === 'courier' ? courierIds : vendorIds).push(d.id);
      }
      if (courierIds.length === 0 && vendorIds.length === 0) return { couriers: 0, shops: 0 };

      this.logger.log(`Retrying payouts refused for want of balance (${source}): ${courierIds.length} courier(s), ${vendorIds.length} shop(s)`);
      if (courierIds.length > 0) await this.payouts.runBatch({ trigger: 'schedule', onlyCourierIds: courierIds });
      if (vendorIds.length > 0) await this.merchantPayouts.runBatch({ trigger: 'schedule', onlyVendorIds: vendorIds });
      return { couriers: courierIds.length, shops: vendorIds.length };
    } finally {
      this.running = false;
    }
  }

  /**
   * The platform's Stripe balance beside what the next runs will draw on it,
   * and what was already refused for want of it — for the back office, so a
   * shortfall shows before the weekly run meets it.
   */
  async balanceReport() {
    const [balance, couriersDueCad, shopsOwed, refusedCouriers, refusedShops] = await Promise.all([
      this.payments.isConfigured ? this.payments.balanceCad() : Promise.resolve(null),
      this.payouts.payableCad(),
      this.merchantPayouts.owed(),
      this.payouts.refusedForFunds(),
      this.merchantPayouts.refusedForFunds(),
    ]);
    const shopsDueCad = round2(
      shopsOwed.shops.filter((s) => s.hasStripeAccount && s.pendingCad > 0).reduce((sum, s) => sum + s.pendingCad, 0)
    );
    const dueCad = round2(couriersDueCad + shopsDueCad);
    return {
      configured: balance !== null,
      availableCad: balance?.availableCad ?? null,
      pendingCad: balance?.pendingCad ?? null,
      couriersDueCad,
      shopsDueCad,
      dueCad,
      shortCad: balance ? round2(Math.max(0, dueCad - balance.availableCad)) : null,
      refused: {
        couriers: refusedCouriers.length,
        couriersCad: round2(refusedCouriers.reduce((sum, c) => sum + c.amountCad, 0)),
        shops: refusedShops.map((s) => ({ name: s.name, amountCad: s.amountCad })),
      },
    };
  }

  /** Couriers and shops whose payout waits on the balance — the Virements badge. Zero when it cannot be read. */
  async refusedCount(): Promise<number> {
    try {
      const [couriers, shops] = await Promise.all([this.payouts.refusedForFunds(), this.merchantPayouts.refusedForFunds()]);
      return couriers.length + shops.length;
    } catch {
      return 0;
    }
  }

  /**
   * Tells the administrators who can pay that Stripe refused transfers for want
   * of balance — by email, the moment it happens; the back office shows it on
   * the Virements badge too. Never throws: a warning must not fail a run.
   */
  async warnRefused(refused: {
    shops: { name: string; amountCad: number }[];
    couriers: { count: number; amountCad: number };
  }): Promise<void> {
    if (refused.shops.length === 0 && refused.couriers.count === 0) return;
    try {
      const [to, balance] = await Promise.all([
        this.payoutAdminEmails(),
        this.payments.balanceCad().catch(() => null),
      ]);
      if (to.length === 0) {
        this.logger.warn('Payouts were refused for want of balance and no administrator can be told: none has payouts.run.');
        return;
      }
      const mail = payoutsRefusedMail({ ...refused, availableCad: balance?.availableCad ?? null });
      await Promise.all(to.map((address) => this.mail.send({ to: address, ...mail })));
    } catch (error) {
      this.logger.warn(`Refused-payout warning not sent: ${String(error)}`);
    }
  }

  /** The administrators whose role can run payouts — the ones a refusal is for. */
  private async payoutAdminEmails(): Promise<string[]> {
    const roles = await unwrap<{ id: string }[]>(this.db.from('admin_roles').select('id').contains('permissions', ['payouts.run']));
    if (roles.length === 0) return [];
    const admins = await unwrap<{ id: string }[]>(
      this.db
        .from('profiles')
        .select('id')
        .in(
          'admin_role_id',
          roles.map((r) => r.id)
        )
    );
    if (admins.length === 0) return [];
    const users = await unwrap<{ email: string | null }[]>(this.db.rpc('admin_auth_users', { p_ids: admins.map((a) => a.id) }));
    return users.map((u) => u.email).filter((e): e is string => Boolean(e));
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
