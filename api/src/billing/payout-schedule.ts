/**
 * When the weekly payouts go out: a day of the week and an hour, in Montréal
 * time — set from the back office (`platform_settings.payout_weekday` and
 * `payout_time`, migration 0075), not written in the code.
 */
export interface PayoutSchedule {
  /** 0 Sunday … 6 Saturday, as `Date.getDay()` counts. */
  weekday: number;
  /** `HH:MM`, 24-hour, Montréal time. */
  time: string;
}

/** Friday 03:00: after the week's last deliveries, before anyone checks their earnings in the morning. */
export const DEFAULT_PAYOUT_SCHEDULE: PayoutSchedule = { weekday: 5, time: '03:00' };

export const PAYOUT_TIME_ZONE = 'America/Montreal';

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The schedule as stored, falling back to Friday 03:00 for a value that cannot be read. */
export function payoutScheduleOf(input: { payoutWeekday?: unknown; payoutTime?: unknown }): PayoutSchedule {
  const weekday = Number(input.payoutWeekday);
  const time = typeof input.payoutTime === 'string' && TIME_RE.test(input.payoutTime) ? input.payoutTime : null;
  return {
    weekday: Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 ? weekday : DEFAULT_PAYOUT_SCHEDULE.weekday,
    time: time ?? DEFAULT_PAYOUT_SCHEDULE.time,
  };
}

/**
 * The latest moment the run was due, at or before `now` — this week's if its
 * hour has passed, last week's otherwise. The scheduler runs the payouts when
 * this moves past the last run it recorded.
 */
export function lastPayoutDue(schedule: PayoutSchedule, now: Date): Date {
  const today = calendarDay(now);
  for (let back = 0; back <= 7; back++) {
    const day = shiftDay(today, -back);
    if (weekdayOf(day) !== schedule.weekday) continue;
    const due = montrealWallTime(day, schedule.time);
    if (due.getTime() <= now.getTime()) return due;
  }
  // Unreachable: two occurrences of a weekday always sit within eight days.
  return montrealWallTime(shiftDay(today, -7), schedule.time);
}

/** The next moment the run is due, strictly after `now` — what "next payout" shows. */
export function nextPayoutDue(schedule: PayoutSchedule, now: Date): Date {
  const today = calendarDay(now);
  for (let ahead = 0; ahead <= 7; ahead++) {
    const day = shiftDay(today, ahead);
    if (weekdayOf(day) !== schedule.weekday) continue;
    const due = montrealWallTime(day, schedule.time);
    if (due.getTime() > now.getTime()) return due;
  }
  return montrealWallTime(shiftDay(today, 7), schedule.time);
}

/** `yyyy-mm-dd`, the calendar day an instant falls on in Montréal. */
export function montrealDay(instant: Date): string {
  return calendarDay(instant);
}

// ── calendar arithmetic on Montréal days ─────────────────────────────────────

function calendarDay(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PAYOUT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** A calendar day moved by whole days — on the calendar, not by 24-hour steps, so a DST change cannot skip one. */
function shiftDay(day: string, by: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d + by, 12));
  return at.toISOString().slice(0, 10);
}

function weekdayOf(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

/**
 * The instant a Montréal wall clock reads `time` on `day`.
 *
 * Solved in two passes, as `montrealMidnight` is: the offset depends on the
 * instant being looked for, and one refinement settles it — including on the
 * two days a year the clocks change.
 */
function montrealWallTime(day: string, time: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, h, mi);
  let instant = wall - offsetMs(new Date(wall));
  instant = wall - offsetMs(new Date(instant));
  return new Date(instant);
}

/** How far Montréal's clock is from UTC at an instant, in milliseconds (negative: behind). */
function offsetMs(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: PAYOUT_TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}
