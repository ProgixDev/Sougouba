import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';

import type { Env } from '../config/env.js';
import { isServerless } from '../config/runtime.js';
import { PaymentsService } from '../orders/payments.service.js';
import { MerchantPayoutsService } from './merchant-payouts.service.js';
import { PayoutsService } from './payouts.service.js';
import { PayoutRetryService } from './payout-retry.service.js';

/**
 * Friday at 03:00 Montreal time, matching `PAYOUT_WEEKDAY` in the mobile app's
 * `lib/courierAnalytics.ts` — which promises couriers a Friday payout and had
 * nothing behind it.
 *
 * The hour is deliberate: after the week's last deliveries have completed and
 * before anyone checks their earnings screen in the morning.
 *
 * ⚠️ Same single-instance caveat as the dispatch scheduler, and it matters more
 * here because this one moves money. Two replicas would both fire; the
 * per-courier idempotency key means Stripe would refuse the duplicate rather
 * than pay twice, so the failure mode is wasted calls and confusing logs rather
 * than double payment — but that is a guard, not a design. A real scheduler or
 * a Postgres advisory lock is Phase 10's job.
 */
@Injectable()
export class PayoutsScheduler {
  private readonly logger = new Logger(PayoutsScheduler.name);
  private running = false;

  constructor(
    private readonly payouts: PayoutsService,
    private readonly merchantPayouts: MerchantPayoutsService,
    private readonly payments: PaymentsService,
    private readonly config: ConfigService<Env, true>,
    private readonly retry: PayoutRetryService
  ) {}

  /** Just the two vars `isServerless` reads, so the check stays a pure function. */
  private get env(): Pick<Env, 'VERCEL' | 'SERVERLESS'> {
    return {
      VERCEL: this.config.get('VERCEL', { infer: true }),
      SERVERLESS: this.config.get('SERVERLESS', { infer: true }),
    };
  }


  /**
   * The timer that owns the weekly courier payout on a long-running host. On serverless it
   * stands down and platform cron calls `weekly` directly — see
   * `cron/cron.controller.ts`.
   */
  // ⚠️ TEMPORARY test schedule (2026-11-30): Monday 19:40, Algeria time, to see
  // the weekly run fire on Render. The zone is explicit, so the server's own
  // clock (UTC, in Virginia) does not matter. Restore Friday 03:00 Montréal —
  // `@Cron('0 3 * * 5', { timeZone: 'America/Montreal' })` — once seen.
  @Cron('40 19 * * 1', { timeZone: 'Africa/Algiers' })
  async scheduledWeekly(): Promise<void> {
    if (isServerless(this.env)) return;
    await this.weekly();
  }

  async weekly(): Promise<void> {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;

    // Without a key this would throw once a week into a log nobody reads. Say
    // so plainly instead — an unpaid courier is a real problem and "Stripe was
    // never configured" is the answer someone will need.
    if (!this.payments.isConfigured) {
      this.logger.error('Weekly courier payout skipped: STRIPE_SECRET_KEY is unset. Couriers are accruing unpaid.');
      return;
    }

    if (this.running) {
      this.logger.warn('Skipping the weekly payout: the previous run is still going');
      return;
    }
    this.running = true;

    // Refused for want of balance, couriers and shops alike: one warning for the run.
    const refused = { shops: [] as { name: string; amountCad: number }[], couriers: { count: 0, amountCad: 0 } };

    try {
      const result = await this.payouts.runBatch({ trigger: 'schedule' });
      this.logger.log(`Weekly payout complete: ${JSON.stringify(result)}`);
      refused.couriers = { count: result.refusedForFunds, amountCad: result.refusedCad };
    } catch (error) {
      // Never let this kill the cron — a thrown error here would stop every
      // future payout for the life of the process.
      this.logger.error(`Weekly payout failed: ${String(error)}`);
    }

    // The shops, the same morning. Its own try: a courier run that failed must
    // not be what keeps the shops unpaid, nor the other way round.
    try {
      const result = await this.merchantPayouts.runBatch({ trigger: 'schedule' });
      this.logger.log(`Weekly shop payout complete: ${JSON.stringify(result)}`);
      refused.shops = result.refusedShops;
    } catch (error) {
      this.logger.error(`Weekly shop payout failed: ${String(error)}`);
    } finally {
      this.running = false;
    }

    // They go again on their own as the balance allows; the administrators
    // hear of it now, rather than from a courier asking where their money is.
    await this.retry.warnRefused(refused);
  }
}
