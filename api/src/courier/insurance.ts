/**
 * A courier's insurance, read as time.
 *
 * The file keeps a policy's expiry the way the card in a glove box prints it —
 * `MM/YYYY` (`courier_insurance.expiry`) — and that means the end of that
 * month: `03/2027` covers the whole of March. Everything that has to act on it
 * goes through here, so "is it expired" has one answer for the form that
 * refuses a lapsed policy, the switch that refuses a shift, and the reminder.
 */

/** Montréal's standard-time offset: the month ends at its midnight, not at Greenwich's. An hour's slack in summer, on the courier's side. */
const MONTREAL_UTC_OFFSET_HOURS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

const EXPIRY = /^(0[1-9]|1[0-2])\/(\d{4})$/;

/** The first instant the policy no longer covers: the start of the month after its expiry. Null when the text is not an expiry. */
export function insuranceEndsAt(mmYyyy: string | null | undefined): Date | null {
  const match = EXPIRY.exec((mmYyyy ?? '').trim());
  if (!match) return null;
  // Month is 1-based in the text and 0-based for `Date.UTC`: passing it as it is names the following month.
  return new Date(Date.UTC(Number(match[2]), Number(match[1]), 1, MONTREAL_UTC_OFFSET_HOURS));
}

/**
 * Whether cover has run out. An expiry that cannot be read is treated as run
 * out: a motor vehicle with no readable policy is not one to send onto the road.
 */
export function isInsuranceExpired(mmYyyy: string | null | undefined, now: Date = new Date()): boolean {
  const ends = insuranceEndsAt(mmYyyy);
  return ends === null || now.getTime() >= ends.getTime();
}

/** Whole days of cover left — 0 on the last day, negative once it has run out. Null when the expiry cannot be read. */
export function insuranceDaysLeft(mmYyyy: string | null | undefined, now: Date = new Date()): number | null {
  const ends = insuranceEndsAt(mmYyyy);
  if (ends === null) return null;
  return Math.ceil((ends.getTime() - now.getTime()) / DAY_MS) - 1;
}

/** How a courier's file reads its insurance: nothing to show for a bike, then in order, soon to run out, or run out. */
export type InsuranceStanding = 'none' | 'valid' | 'expiring' | 'expired';

/** From how many days before the end a courier is told it is coming. */
export const INSURANCE_WARNING_DAYS = 30;

export function insuranceStanding(vehicle: string, mmYyyy: string | null | undefined, now: Date = new Date()): InsuranceStanding {
  if (vehicle === 'bike') return 'none';
  if (isInsuranceExpired(mmYyyy, now)) return 'expired';
  const left = insuranceDaysLeft(mmYyyy, now);
  return left !== null && left < INSURANCE_WARNING_DAYS ? 'expiring' : 'valid';
}
