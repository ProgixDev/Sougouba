import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';

import type { Env } from '../config/env.js';
import { isServerless } from '../config/runtime.js';
import { InsuranceRemindersService } from './insurance-reminders.service.js';

/** Long enough after start-up for the server to be answering requests first. */
const AFTER_BOOT_MS = 45_000;

/**
 * Every hour: couriers whose insurance is running out, or has
 * (`InsuranceRemindersService.sweep`).
 *
 * Hourly although a policy ends once a month, for the reason the subscription
 * pass runs at start-up too: a host that sleeps when idle stops its timers, and
 * a pass that only ran at one hour of the day would be missed on the days the
 * process was asleep at that hour. The pass itself keeps to the daytime and
 * says each thing once, so running it often costs a read.
 */
@Injectable()
export class InsuranceRemindersScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(InsuranceRemindersScheduler.name);
  private running = false;

  constructor(
    private readonly reminders: InsuranceRemindersService,
    private readonly config: ConfigService<Env, true>
  ) {}

  private get env(): Pick<Env, 'VERCEL' | 'SERVERLESS'> {
    return {
      VERCEL: this.config.get('VERCEL', { infer: true }),
      SERVERLESS: this.config.get('SERVERLESS', { infer: true }),
    };
  }

  onApplicationBootstrap(): void {
    if (isServerless(this.env)) return;
    // `unref`: a pending pass must not keep a process alive that is shutting down.
    setTimeout(() => void this.hourly(), AFTER_BOOT_MS).unref();
  }

  /** The timer that owns it on a long-running host. On serverless it stands down and platform cron calls `hourly`. */
  @Cron(CronExpression.EVERY_HOUR)
  async scheduledHourly(): Promise<void> {
    if (isServerless(this.env)) return;
    await this.hourly();
  }

  async hourly(): Promise<void> {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    if (this.running) return;
    this.running = true;
    try {
      await this.reminders.sweep();
    } catch (error) {
      // Never let this kill the cron — a thrown error would stop every future pass.
      this.logger.error(`Insurance pass failed: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
