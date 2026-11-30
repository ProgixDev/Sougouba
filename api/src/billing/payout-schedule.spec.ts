import { describe, expect, it } from 'vitest';

import { DEFAULT_PAYOUT_SCHEDULE, lastPayoutDue, nextPayoutDue, payoutScheduleOf } from './payout-schedule.js';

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
    const monday = { weekday: 1, time: '19:40' };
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
    expect(payoutScheduleOf({ payoutWeekday: 1, payoutTime: '19:40' })).toEqual({ weekday: 1, time: '19:40' });
  });

  it('falls back to Friday 03:00 for what cannot be read', () => {
    expect(payoutScheduleOf({})).toEqual(FRIDAY_3);
    expect(payoutScheduleOf({ payoutWeekday: 9, payoutTime: '25:00' })).toEqual(FRIDAY_3);
  });
});
