import { Injectable } from '@nestjs/common';

import { SettingsService } from '../loyalty/settings.service.js';
import {
  DEFAULT_PAYOUT_SCHEDULE,
  nextPayoutDue,
  payoutDay,
  payoutScheduleOf,
  type PayoutSchedule,
} from './payout-schedule.js';

/** The weekly payout's day and hour, and the next run, as the apps and the back office show them. */
export interface PayoutScheduleView {
  /** 0 Sunday … 6 Saturday. */
  payoutWeekday: number;
  /** `HH:MM`, on a clock in `payoutTimeZone`. */
  payoutTime: string;
  /** The IANA zone the day and hour are read in — `America/Montreal`. */
  payoutTimeZone: string;
  nextPayoutAt: string;
  /** `yyyy-mm-dd`, the day of `nextPayoutAt` in `payoutTimeZone`. */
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
      payoutTimeZone: schedule.timeZone,
      nextPayoutAt: next.toISOString(),
      nextPayoutOn: payoutDay(next, schedule.timeZone),
    };
  }
}
