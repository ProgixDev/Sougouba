import { Injectable } from '@nestjs/common';

import { SettingsService } from '../loyalty/settings.service.js';
import {
  DEFAULT_PAYOUT_SCHEDULE,
  montrealDay,
  nextPayoutDue,
  payoutScheduleOf,
  type PayoutSchedule,
} from './payout-schedule.js';

/** The weekly payout's day and hour, and the next run, as the apps and the back office show them. */
export interface PayoutScheduleView {
  /** 0 Sunday … 6 Saturday. */
  payoutWeekday: number;
  /** `HH:MM`, Montréal time. */
  payoutTime: string;
  nextPayoutAt: string;
  /** `yyyy-mm-dd`, the Montréal day of `nextPayoutAt`. */
  nextPayoutOn: string;
}

/** The schedule the back office sets (`platform_settings`, migration 0075), read in one place. */
@Injectable()
export class PayoutScheduleService {
  constructor(private readonly settings: SettingsService) {}

  /** Friday 03:00 when the settings cannot be read: a payout late by a setting is better than none. */
  async current(): Promise<PayoutSchedule> {
    try {
      return payoutScheduleOf(await this.settings.all());
    } catch {
      return DEFAULT_PAYOUT_SCHEDULE;
    }
  }

  async view(now = new Date()): Promise<PayoutScheduleView> {
    const schedule = await this.current();
    const next = nextPayoutDue(schedule, now);
    return {
      payoutWeekday: schedule.weekday,
      payoutTime: schedule.time,
      nextPayoutAt: next.toISOString(),
      nextPayoutOn: montrealDay(next),
    };
  }
}
