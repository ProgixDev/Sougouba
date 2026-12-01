import { Inject, Injectable, Logger } from '@nestjs/common';

import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { one } from '../db/embed.js';
import { NotifyService } from '../notifications/notify.service.js';
import { INSURANCE_WARNING_DAYS, insuranceDaysLeft, isInsuranceExpired } from './insurance.js';

/** A second warning, when the first went unanswered. */
const LAST_WARNING_DAYS = 7;

/** Reminders go out in the daytime, Montréal's: nobody renews a policy at three in the morning. */
const DAYTIME = { from: 8, until: 20 };
const MONTREAL_HOUR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal', hour: '2-digit', hourCycle: 'h23' });

type Row = {
  courier_id: string;
  expiry: string;
  expiry_reminded_for: string | null;
  expired_notified_for: string | null;
  couriers: { is_online: boolean } | { is_online: boolean }[] | null;
};

/**
 * Tells a courier their insurance is running out, and takes them off shift
 * when it has (migration 0084).
 *
 * Insurance is the one part of an approved file that goes stale by itself.
 * The big platforms warn ahead and stop a driver going online on an expired
 * document; this is the warning, and the going-off-shift for a courier who was
 * already online when the month ended. (Going *on* shift is refused where the
 * switch is — `CouriersService.setShift`.)
 *
 * Each thing is said once per policy: what was said is noted beside the policy
 * with the expiry it was said about, so a renewed policy is warned about again
 * a year on. Safe to run as often as one likes, and from two replicas at once —
 * the worst that happens is a courier told twice.
 */
@Injectable()
export class InsuranceRemindersService {
  private readonly logger = new Logger(InsuranceRemindersService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notify: NotifyService
  ) {}

  /** Whether `now` is a time of day to write to someone in Montréal. */
  static isDaytime(now: Date): boolean {
    const hour = Number(MONTREAL_HOUR.format(now));
    return hour >= DAYTIME.from && hour < DAYTIME.until;
  }

  async sweep(now: Date = new Date()): Promise<{ warned: number; expired: number }> {
    const done = { warned: 0, expired: 0 };
    if (!InsuranceRemindersService.isDaytime(now)) return done;

    // Approved, motorised couriers and their policy. A bike's old policy, if one is still on file, is nobody's business.
    const { data, error } = await this.db
      .from('courier_insurance')
      .select('courier_id, expiry, expiry_reminded_for, expired_notified_for, couriers!inner(status, vehicle, is_online)')
      .eq('couriers.status', 'approved')
      .neq('couriers.vehicle', 'bike');
    if (error) {
      // A database the migration has not reached has no such columns: nothing to do yet, and not an alarm.
      this.logger.warn(`Insurance reminders could not be read: ${error.message}`);
      return done;
    }

    for (const row of (data ?? []) as unknown as Row[]) {
      const courier = one(row.couriers);
      if (isInsuranceExpired(row.expiry, now)) {
        if (row.expired_notified_for === row.expiry && !courier?.is_online) continue;
        // Off shift first: the offer that would otherwise reach them is the thing that must not happen.
        if (courier?.is_online) await this.db.from('couriers').update({ is_online: false }).eq('id', row.courier_id);
        if (row.expired_notified_for !== row.expiry) {
          await this.db.from('courier_insurance').update({ expired_notified_for: row.expiry }).eq('courier_id', row.courier_id);
          await this.notify.courierInsuranceExpired(row.courier_id);
          done.expired++;
        }
        continue;
      }

      const left = insuranceDaysLeft(row.expiry, now);
      if (left === null || left >= INSURANCE_WARNING_DAYS) continue;
      // `MM/YYYY:30` after the first warning, `MM/YYYY:7` after the last.
      const stage = left < LAST_WARNING_DAYS ? LAST_WARNING_DAYS : INSURANCE_WARNING_DAYS;
      const said = `${row.expiry}:${stage}`;
      if (row.expiry_reminded_for === said || row.expiry_reminded_for === `${row.expiry}:${LAST_WARNING_DAYS}`) continue;
      await this.db.from('courier_insurance').update({ expiry_reminded_for: said }).eq('courier_id', row.courier_id);
      await this.notify.courierInsuranceExpiring(row.courier_id, left);
      done.warned++;
    }

    if (done.warned || done.expired) this.logger.log(`Insurance: ${done.warned} courier(s) warned, ${done.expired} told theirs has run out`);
    return done;
  }
}
