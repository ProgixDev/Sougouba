/**
 * When the weekly payouts go out: a day of the week, an hour, and the time zone
 * that hour is read in — set from the back office
 * (`platform_settings.payout_weekday`, `payout_time`, migration 0075, and
 * `payout_time_zone`, migration 0077), not written in the code.
 */
export interface PayoutSchedule {
  /** 0 Sunday … 6 Saturday, as `Date.getDay()` counts. */
  weekday: number;
  /** `HH:MM`, 24-hour, on a clock in `timeZone`. */
  time: string;
  /** An IANA zone name — `America/Montreal`, `Africa/Algiers`. */
  timeZone: string;
}

export const PAYOUT_TIME_ZONE = 'America/Montreal';

/** Friday 03:00, Montréal: after the week's last deliveries, before anyone checks their earnings in the morning. */
export const DEFAULT_PAYOUT_SCHEDULE: PayoutSchedule = { weekday: 5, time: '03:00', timeZone: PAYOUT_TIME_ZONE };

/** Whether this runtime knows the zone by that name — the test the back office's choice has to pass. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The schedule as stored, falling back to Friday 03:00, Montréal, for a value that cannot be read. */
export function payoutScheduleOf(input: { payoutWeekday?: unknown; payoutTime?: unknown; payoutTimeZone?: unknown }): PayoutSchedule {
  const weekday = Number(input.payoutWeekday);
  const time = typeof input.payoutTime === 'string' && TIME_RE.test(input.payoutTime) ? input.payoutTime : null;
  return {
    weekday: Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 ? weekday : DEFAULT_PAYOUT_SCHEDULE.weekday,
    time: time ?? DEFAULT_PAYOUT_SCHEDULE.time,
    // Absent against a database migration 0077 has not reached: Montréal, as it always was.
    timeZone: isTimeZone(input.payoutTimeZone) ? input.payoutTimeZone : DEFAULT_PAYOUT_SCHEDULE.timeZone,
  };
}

/**
 * The latest moment the run was due, at or before `now` — this week's if its
 * hour has passed, last week's otherwise. The scheduler runs the payouts when
 * this moves past the last run it recorded.
 */
export function lastPayoutDue(schedule: PayoutSchedule, now: Date): Date {
  const today = calendarDay(now, schedule.timeZone);
  for (let back = 0; back <= 7; back++) {
    const day = shiftDay(today, -back);
    if (weekdayOf(day) !== schedule.weekday) continue;
    const due = wallTime(day, schedule.time, schedule.timeZone);
    if (due.getTime() <= now.getTime()) return due;
  }
  // Unreachable: two occurrences of a weekday always sit within eight days.
  return wallTime(shiftDay(today, -7), schedule.time, schedule.timeZone);
}

/** The next moment the run is due, strictly after `now` — what "next payout" shows. */
export function nextPayoutDue(schedule: PayoutSchedule, now: Date): Date {
  const today = calendarDay(now, schedule.timeZone);
  for (let ahead = 0; ahead <= 7; ahead++) {
    const day = shiftDay(today, ahead);
    if (weekdayOf(day) !== schedule.weekday) continue;
    const due = wallTime(day, schedule.time, schedule.timeZone);
    if (due.getTime() > now.getTime()) return due;
  }
  return wallTime(shiftDay(today, 7), schedule.time, schedule.timeZone);
}

/** `yyyy-mm-dd`, the calendar day an instant falls on in the payouts' time zone. */
export function payoutDay(instant: Date, timeZone: string = PAYOUT_TIME_ZONE): string {
  return calendarDay(instant, timeZone);
}

// ── calendar arithmetic on the days of a time zone ───────────────────────────

function calendarDay(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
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
 * The instant a wall clock in `timeZone` reads `time` on `day`.
 *
 * Solved in two passes, as `montrealMidnight` is: the offset depends on the
 * instant being looked for, and one refinement settles it — including on the
 * days the clocks change, in a zone that changes them.
 */
function wallTime(day: string, time: string, timeZone: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, h, mi);
  let instant = wall - offsetMs(new Date(wall), timeZone);
  instant = wall - offsetMs(new Date(instant), timeZone);
  return new Date(instant);
}

/** How far the zone's clock is from UTC at an instant, in milliseconds (negative: behind). */
function offsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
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
