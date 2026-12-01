import { describe, expect, it } from 'vitest';

import { insuranceDaysLeft, insuranceEndsAt, insuranceStanding, isInsuranceExpired } from './insurance.js';

/** Montréal time, written as the UTC instant it is (standard time, UTC−5). */
const montreal = (iso: string) => new Date(`${iso}-05:00`);

describe('a courier’s insurance, read as time', () => {
  it('covers the whole month it names, to Montréal’s midnight', () => {
    expect(isInsuranceExpired('03/2027', montreal('2027-03-01T00:00:00'))).toBe(false);
    expect(isInsuranceExpired('03/2027', montreal('2027-03-31T23:59:59'))).toBe(false);
    expect(isInsuranceExpired('03/2027', montreal('2027-04-01T00:00:00'))).toBe(true);
  });

  it('runs out with the year when it names December', () => {
    expect(insuranceEndsAt('12/2027')?.toISOString()).toBe('2028-01-01T05:00:00.000Z');
    expect(isInsuranceExpired('12/2027', montreal('2027-12-31T23:00:00'))).toBe(false);
    expect(isInsuranceExpired('12/2027', montreal('2028-01-01T00:00:01'))).toBe(true);
  });

  it('counts the days left: 0 on the last day, negative afterwards', () => {
    expect(insuranceDaysLeft('03/2027', montreal('2027-03-31T12:00:00'))).toBe(0);
    expect(insuranceDaysLeft('03/2027', montreal('2027-03-30T12:00:00'))).toBe(1);
    expect(insuranceDaysLeft('03/2027', montreal('2027-03-01T12:00:00'))).toBe(30);
    expect(insuranceDaysLeft('03/2027', montreal('2027-04-02T12:00:00'))).toBeLessThan(0);
  });

  it('treats what it cannot read as run out, and says it cannot count it', () => {
    for (const unreadable of [null, undefined, '', '13/2027', '3/2027', '2027-03', 'mars 2027']) {
      expect(isInsuranceExpired(unreadable, montreal('2020-01-01T00:00:00'))).toBe(true);
      expect(insuranceDaysLeft(unreadable)).toBeNull();
    }
  });

  it('reads a file’s standing: none for a bike, then valid, soon to run out, run out', () => {
    const now = montreal('2027-03-10T12:00:00');
    expect(insuranceStanding('bike', null, now)).toBe('none');
    // A bike that once was a scooter may still have a policy on file: it is not asked for.
    expect(insuranceStanding('bike', '01/2020', now)).toBe('none');
    expect(insuranceStanding('scooter', '09/2027', now)).toBe('valid');
    expect(insuranceStanding('car', '03/2027', now)).toBe('expiring');
    expect(insuranceStanding('car', '02/2027', now)).toBe('expired');
    expect(insuranceStanding('scooter', null, now)).toBe('expired');
  });
});
