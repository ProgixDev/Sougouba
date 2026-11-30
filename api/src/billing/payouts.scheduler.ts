import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';

import type { Env } from '../config/env.js';
import { isServerless } from '../config/runtime.js';
import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { PaymentsService } from '../orders/payments.service.js';
import { MerchantPayoutsService } from './merchant-payouts.service.js';
import { lastPayoutDue } from './payout-schedule.js';
import { PayoutScheduleService } from './payout-schedule.service.js';
import { PayoutsService } from './payouts.service.js';
import { PayoutRetryService } from './payout-retry.service.js';

/** Before migration 0075, with no column to claim in, a run is not caught up later than this after its hour. */
const MEMORY_CATCH_UP_MS = 10 * 60 * 1000;

/**
 * The weekly payouts — couriers, then shops — on the day and at the hour the
 * back office sets (`platform_settings.payout_weekday` / `payout_time` /
 * `payout_time_zone`; Friday 03:00, Montréal, unless changed: after the week's last deliveries, before
 * anyone checks their earnings in the morning).
 *
 * No fixed timer: a tick every minute asks whether the run is due, and claims it
 * in the database before running it (`claim`). So a change of day takes effect
 * without a deploy; two servers cannot both run it; and a server that was
 * asleep at the hour — Render's free plan sleeps — runs it when it wakes, late
 * rather than a week later.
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
    private readonly retry: PayoutRetryService,
    private readonly schedule: PayoutScheduleService,
    @Inject(DB) private readonly db: Db
  ) {}

  /** The latest due time known to be taken care of, here or by another server: no need to ask again. */
  private settledDue = 0;

  /** Just the two vars `isServerless` reads, so the check stays a pure function. */
  private get env(): Pick<Env, 'VERCEL' | 'SERVERLESS'> {
    return {
      VERCEL: this.config.get('VERCEL', { infer: true }),
      SERVERLESS: this.config.get('SERVERLESS', { infer: true }),
    };
  }


  /**
   * Every minute on a long-running host: is the weekly run due? On serverless it
   * stands down and platform cron calls `weekly` directly — see
   * `cron/cron.controller.ts`.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<void> {
    if (isServerless(this.env)) return;
    await this.runIfDue();
  }

  /**
   * Runs the weekly payouts if one has come due and nobody has run it yet.
   * True when this call ran them.
   */
  async runIfDue(now = new Date()): Promise<boolean> {
    if (this.running || this.config.get('NODE_ENV', { infer: true }) === 'test') return false;
    const due = lastPayoutDue(await this.schedule.current(), now);
    if (due.getTime() <= this.settledDue) return false;

    const claimed = await this.claim(due, now);
    // The database did not answer: ask again at the next tick.
    if (claimed === null) return false;
    this.settledDue = due.getTime();
    if (!claimed) return false;

    this.logger.log(`Weekly payout due at ${due.toISOString()}: running it`);
    await this.weekly();
    return true;
  }

  /**
   * Claims the run due at `due` by moving `payouts_last_run_at` past it — one
   * update that only matches while the mark is still behind, so of two servers
   * or two ticks exactly one runs it.
   *
   * Without the column (a database migration 0075 has not reached) only a run
   * due in the last few minutes is taken: a server just started cannot tell
   * whether last Friday's was paid, and must not pay it again. Null when the
   * database could not be asked.
   */
  private async claim(due: Date, now: Date): Promise<boolean | null> {
    const { data, error } = await this.db
      .from('platform_settings')
      .update({ payouts_last_run_at: now.toISOString() })
      .eq('id', 1)
      .or(`payouts_last_run_at.is.null,payouts_last_run_at.lt."${due.toISOString()}"`)
      .select('id');
    if (!error) return (data ?? []).length > 0;
    // PostgREST's unknown column, in the body or in the filter.
    if (error.code === 'PGRST204' || error.code === '42703') return now.getTime() - due.getTime() <= MEMORY_CATCH_UP_MS;
    this.logger.warn(`Could not claim the weekly payout due at ${due.toISOString()}: ${error.message}`);
    return null;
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
