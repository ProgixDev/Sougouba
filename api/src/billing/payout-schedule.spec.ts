import { describe, expect, it } from 'vitest';

import { DEFAULT_PAYOUT_SCHEDULE, isTimeZone, lastPayoutDue, nextPayoutDue, payoutDay, payoutScheduleOf } from './payout-schedule.js';

const FRIDAY_3 = DEFAULT_PAYOUT_SCHEDULE;

describe('lastPayoutDue — Friday 03:00, Montréal', () => {
  it('is this Friday once its 03:00 has passed', () => {
    // Friday 4 December 2026, 09:00 in Montréal (EST, UTC−5) = 14:00 UTC.
    expect(lastPayoutDue(FRIDAY_3, new Date('2026-12-04T14:00:00Z')).toISOString()).toBe('2026-12-04T08:00:00.000Z');
  });

  it('is last Friday before this one’s 03:00 — and on a Monday', () => {
    expect(lastPayoutDue(FRIDAY_3, new Date('2026-12-04T07:59:00Z')).toISOString()).toBe('2026-11-27T08:00:00.000Z');
    expect(lastPayoutDue(FRIDAY_3, new Date('2026-11-30T18:00:00Z')).toISOString()).toBe('2026-11-27T08:00:00.000Z');
  });

  it('follows the clocks in summer (EDT, UTC−4)', () => {
    // Friday 3 July 2026, 03:00 EDT = 07:00 UTC.
    expect(lastPayoutDue(FRIDAY_3, new Date('2026-07-03T12:00:00Z')).toISOString()).toBe('2026-07-03T07:00:00.000Z');
  });

  it('lands on the right hour across the change of clocks', () => {
    // Sunday 1 November 2026 the clocks go back: Friday 30 Oct is EDT, Friday 6 Nov EST.
    expect(lastPayoutDue(FRIDAY_3, new Date('2026-11-02T12:00:00Z')).toISOString()).toBe('2026-10-30T07:00:00.000Z');
    expect(lastPayoutDue(FRIDAY_3, new Date('2026-11-06T09:00:00Z')).toISOString()).toBe('2026-11-06T08:00:00.000Z');
  });

  it('takes another day and hour', () => {
    // Monday 19:40 Montréal: 30 Nov 2026 is a Monday; 19:40 EST = 00:40 UTC the next day.
    const monday = { weekday: 1, time: '19:40', timeZone: 'America/Montreal' };
    expect(lastPayoutDue(monday, new Date('2026-12-01T01:00:00Z')).toISOString()).toBe('2026-12-01T00:40:00.000Z');
  });
});

describe('nextPayoutDue', () => {
  it('is next Friday once this one has run', () => {
    expect(nextPayoutDue(FRIDAY_3, new Date('2026-12-04T09:00:00Z')).toISOString()).toBe('2026-12-11T08:00:00.000Z');
  });

  it('is this Friday before its hour', () => {
    expect(nextPayoutDue(FRIDAY_3, new Date('2026-11-30T18:00:00Z')).toISOString()).toBe('2026-12-04T08:00:00.000Z');
  });
});

describe('payoutScheduleOf', () => {
  it('reads what is stored', () => {
    expect(payoutScheduleOf({ payoutWeekday: 1, payoutTime: '19:40', payoutTimeZone: 'Africa/Algiers' })).toEqual({
      weekday: 1,
      time: '19:40',
      timeZone: 'Africa/Algiers',
    });
  });

  it('keeps Montréal when no zone is stored, or one this server does not know', () => {
    expect(payoutScheduleOf({ payoutWeekday: 1, payoutTime: '19:40' }).timeZone).toBe('America/Montreal');
    expect(payoutScheduleOf({ payoutWeekday: 1, payoutTime: '19:40', payoutTimeZone: 'Mars/Olympus' }).timeZone).toBe('America/Montreal');
  });

  it('falls back to Friday 03:00 for what cannot be read', () => {
    expect(payoutScheduleOf({})).toEqual(FRIDAY_3);
    expect(payoutScheduleOf({ payoutWeekday: 9, payoutTime: '25:00' })).toEqual(FRIDAY_3);
  });
});

describe('the time zone the day and hour are read in', () => {
  // 30 November 2026 is a Monday. Algiers is UTC+1 all year.
  const algiers = { weekday: 1, time: '19:40', timeZone: 'Africa/Algiers' };

  it('runs at the hour on that zone’s clock', () => {
    // Monday 19:40 in Algiers = 18:40 UTC.
    expect(lastPayoutDue(algiers, new Date('2026-11-30T19:00:00Z')).toISOString()).toBe('2026-11-30T18:40:00.000Z');
    // Twenty minutes before: still last Monday's.
    expect(lastPayoutDue(algiers, new Date('2026-11-30T18:20:00Z')).toISOString()).toBe('2026-11-23T18:40:00.000Z');
    expect(nextPayoutDue(algiers, new Date('2026-11-30T18:20:00Z')).toISOString()).toBe('2026-11-30T18:40:00.000Z');
  });

  it('is a different moment for the same day and hour in another zone', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    const montreal = lastPayoutDue({ weekday: 5, time: '03:00', timeZone: 'America/Montreal' }, now);
    const inAlgiers = lastPayoutDue({ weekday: 5, time: '03:00', timeZone: 'Africa/Algiers' }, now);
    expect(montreal.toISOString()).toBe('2026-12-04T08:00:00.000Z');
    expect(inAlgiers.toISOString()).toBe('2026-12-04T02:00:00.000Z');
  });

  it('takes the weekday from that zone’s calendar, not from UTC', () => {
    // Friday 03:00 in Auckland (UTC+13 in December) is Thursday 14:00 UTC.
    const auckland = { weekday: 5, time: '03:00', timeZone: 'Pacific/Auckland' };
    expect(lastPayoutDue(auckland, new Date('2026-12-03T15:00:00Z')).toISOString()).toBe('2026-12-03T14:00:00.000Z');
    // And the day shown for it is Friday the 4th, the day it is there.
    expect(payoutDay(nextPayoutDue(auckland, new Date('2026-12-03T10:00:00Z')), auckland.timeZone)).toBe('2026-12-04');
  });

  it('knows a zone from a name that is not one', () => {
    expect(isTimeZone('America/Montreal')).toBe(true);
    expect(isTimeZone('Africa/Algiers')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
    expect(isTimeZone('')).toBe(false);
    expect(isTimeZone(5)).toBe(false);
  });
});
