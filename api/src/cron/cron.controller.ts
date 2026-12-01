import { BadRequestException, Controller, Get, Logger, Post, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

import { RetentionScheduler } from '../admin/retention.scheduler.js';
import { PayoutsScheduler } from '../billing/payouts.scheduler.js';
import { StatementsScheduler } from '../billing/statements/statements.scheduler.js';
import { SubscriptionEnforcementScheduler } from '../billing/subscription-enforcement.scheduler.js';
import { DispatchScheduler } from '../courier/dispatch.scheduler.js';
import { InsuranceRemindersScheduler } from '../courier/insurance-reminders.scheduler.js';
import { StalledOrdersScheduler } from '../orders/stalled-orders.service.js';
import { CronGuard } from './cron.guard.js';
import { both } from '../common/i18n/bilingual.js';

/**
 * The background jobs, exposed as HTTP so a serverless host can run them.
 *
 * On a VPS none of this is used: the in-process timers fire and these routes
 * just sit there, refusing anyone without the secret. That is the point — the
 * schedulers were built, tested and walked as timers, so rather than rewrite
 * them for a platform that cannot hold a process, this hands the platform a
 * doorbell for the methods they already call.
 *
 * Each job is exposed twice, as `GET` (what Vercel Cron issues) and as `POST`
 * (what a human reaching for curl will type), by two handlers delegating to
 * one method. Two route decorators on a *single* handler would not work:
 * `@Get` and `@Post` write the same Nest metadata key, so one silently wins
 * and the other route never exists.
 *
 * The work is not idempotent in the HTTP sense, but each job defends itself:
 * dispatch is a compare-and-swap, payouts carry a per-courier idempotency key,
 * and the purge only deletes what is already past its retention window.
 */
@ApiExcludeController()
@UseGuards(CronGuard)
@Controller('internal/cron')
export class CronController {
  private readonly logger = new Logger(CronController.name);

  constructor(
    private readonly dispatch: DispatchScheduler,
    private readonly payouts: PayoutsScheduler,
    private readonly retention: RetentionScheduler,
    private readonly statements: StatementsScheduler,
    private readonly stalled: StalledOrdersScheduler,
    private readonly subscriptions: SubscriptionEnforcementScheduler,
    private readonly insurance: InsuranceRemindersScheduler
  ) {}

  /**
   * One dispatch tick: expire offers nobody answered, offer waiting orders to
   * the nearest free courier.
   *
   * **Not scheduled** (removed from `vercel.json` on 2026-10-25). It ran every
   * minute as a safety net, and on Vercel that cost far more than it caught:
   * a container woken 1,440 times a day never scales to zero, so the API was
   * billed as an always-on machine — 88 % of the team's provisioned memory
   * from 16 to 19 October, while nothing was being dispatched.
   *
   * Nothing depends on it. `DispatchScheduler.nudge` already runs a tick from
   * every request that can make dispatch possible: an order placed, a courier
   * coming on shift, and an online courier's heartbeat and 5-second offer poll
   * — which is also what expires and re-offers a lapsed offer. With no courier
   * online there is nobody to offer to, so a timer would only find nothing.
   *
   * Kept as a route so an external scheduler, or a person, can still force a
   * tick. On the VPS the 5-second timer owns dispatch and this goes unused.
   */
  @Get('dispatch')
  dispatchTickViaGet(): Promise<{ ok: true }> {
    return this.dispatchTick();
  }

  @Post('dispatch')
  dispatchTickViaPost(): Promise<{ ok: true }> {
    return this.dispatchTick();
  }

  private async dispatchTick(): Promise<{ ok: true }> {
    await this.dispatch.tick();
    // And what dispatch could not place: flag, or cancel, the orders no courier took.
    await this.stalled.tick();
    return { ok: true };
  }

  /** The weekly payouts, couriers then shops — run only once due. */
  @Get('payouts')
  weeklyPayoutsViaGet(): Promise<{ ok: true }> {
    return this.weeklyPayouts();
  }

  @Post('payouts')
  weeklyPayoutsViaPost(): Promise<{ ok: true }> {
    return this.weeklyPayouts();
  }

  private async weeklyPayouts(): Promise<{ ok: true }> {
    // Only when due, by the day and hour the back office sets, and not already
    // run by another server: the platform's timer is a daily check, not the day.
    await this.payouts.runIfDue();
    return { ok: true };
  }

  /** The hourly pass over every shop's subscription: offline when it is not in order, back when it is. */
  @Get('subscriptions')
  subscriptionPassViaGet(): Promise<{ ok: true }> {
    return this.subscriptionPass();
  }

  @Post('subscriptions')
  subscriptionPassViaPost(): Promise<{ ok: true }> {
    return this.subscriptionPass();
  }

  private async subscriptionPass(): Promise<{ ok: true }> {
    await this.subscriptions.hourly();
    return { ok: true };
  }

  /**
   * The hourly pass over couriers' insurance: a warning when it is running
   * out, off shift when it has. On a long-running host its own timer runs it;
   * this is for a host with none.
   */
  @Get('courier-insurance')
  insurancePassViaGet(): Promise<{ ok: true }> {
    return this.insurancePass();
  }

  @Post('courier-insurance')
  insurancePassViaPost(): Promise<{ ok: true }> {
    return this.insurancePass();
  }

  private async insurancePass(): Promise<{ ok: true }> {
    await this.insurance.hourly();
    return { ok: true };
  }

  /** The nightly purge of location pings and delivery proofs past retention. */
  @Get('retention')
  nightlyRetentionViaGet(): Promise<{ ok: true }> {
    return this.nightlyRetention();
  }

  @Post('retention')
  nightlyRetentionViaPost(): Promise<{ ok: true }> {
    return this.nightlyRetention();
  }

  private async nightlyRetention(): Promise<{ ok: true }> {
    await this.retention.nightly();
    return { ok: true };
  }

  /**
   * The merchant statements for a month that is over — by default the one
   * before today's, which is what the 1st-of-the-month schedule wants.
   *
   * `?period=2026-10` re-runs a past month by hand; `?email=0` issues the
   * statements without mailing them, for catching up on old months without
   * every shop receiving six emails at once. Safe to repeat either way: a
   * statement exists once per shop per month, and one already sent is not
   * sent again.
   */
  @Get('statements')
  monthlyStatementsViaGet(@Query('period') period?: string, @Query('email') email?: string): Promise<{ ok: true }> {
    return this.monthlyStatements(period, email);
  }

  @Post('statements')
  monthlyStatementsViaPost(@Query('period') period?: string, @Query('email') email?: string): Promise<{ ok: true }> {
    return this.monthlyStatements(period, email);
  }

  private async monthlyStatements(period?: string, email?: string): Promise<{ ok: true }> {
    if (period !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      throw new BadRequestException(both('La période doit être au format AAAA-MM', 'period must be YYYY-MM'));
    }
    await this.statements.monthly(period, email !== '0' && email !== 'false');
    return { ok: true };
  }
}
