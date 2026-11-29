import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LOYALTY_RATES,
  isDoublePointsActive,
  liveBalance,
  pointsEarnedFor,
  pointsExpiryFrom,
  qualifiesForReferralReward,
  type LoyaltyRates,
} from './loyalty-rules.js';

const rates = (overrides: Partial<LoyaltyRates> = {}): LoyaltyRates => ({ ...DEFAULT_LOYALTY_RATES, ...overrides });

describe('pointsEarnedFor', () => {
  it('earns 1 point per dollar of subtotal, floored', () => {
    // A shopper does not earn a fractional point on the cents.
    expect(pointsEarnedFor(60, rates())).toBe(60);
    expect(pointsEarnedFor(60.99, rates())).toBe(60);
    expect(pointsEarnedFor(0, rates())).toBe(0);
  });

  it('never earns on a negative subtotal', () => {
    expect(pointsEarnedFor(-50, rates())).toBe(0);
  });

  it('follows an admin-changed rate', () => {
    // The whole reason these are parameters: the brief puts the rates under an
    // administrator's control, so a changed rate has to take effect without a
    // deploy.
    expect(pointsEarnedFor(60, rates({ pointsPerCad: 2 }))).toBe(120);
  });
});

describe('isDoublePointsActive', () => {
  const jan15 = new Date('2026-01-15T12:00:00Z');

  it('is off unless the toggle is on', () => {
    expect(isDoublePointsActive(rates(), jan15)).toBe(false);
  });

  it('is on with the toggle and no window — the old boolean’s behaviour', () => {
    expect(isDoublePointsActive(rates({ doublePointsActive: true }), jan15)).toBe(true);
  });

  it('respects a window, so a promotion ends itself', () => {
    // The failure this prevents: an admin flips the switch for one Saturday and
    // forgets to flip it back, doubling every point the platform issues
    // indefinitely.
    const windowed = rates({
      doublePointsActive: true,
      doublePointsStartsAt: new Date('2026-01-10T00:00:00Z'),
      doublePointsEndsAt: new Date('2026-01-11T00:00:00Z'),
    });
    expect(isDoublePointsActive(windowed, new Date('2026-01-09T23:59:00Z'))).toBe(false);
    expect(isDoublePointsActive(windowed, new Date('2026-01-10T00:00:00Z'))).toBe(true);
    expect(isDoublePointsActive(windowed, new Date('2026-01-10T23:59:00Z'))).toBe(true);
    // End-exclusive, matching how shop hours are treated elsewhere.
    expect(isDoublePointsActive(windowed, new Date('2026-01-11T00:00:00Z'))).toBe(false);
  });

  it('doubles what an order earns while it runs', () => {
    const on = rates({ doublePointsActive: true });
    expect(pointsEarnedFor(60, on, jan15)).toBe(120);
  });
});

describe('pointsExpiryFrom', () => {
  it('expires twelve months after the earn', () => {
    expect(pointsExpiryFrom(new Date('2026-01-15T12:00:00Z'), rates())).toEqual(new Date('2027-01-15T12:00:00Z'));
  });

  it('rolls a month-end date without inventing a day', () => {
    // 31 August + 12 months is 31 August, not 1 September — but `setMonth` on a
    // 31st into a 30-day month rolls forward, so this pins the behaviour rather
    // than assuming it.
    expect(pointsExpiryFrom(new Date('2026-08-31T12:00:00Z'), rates())).toEqual(new Date('2027-08-31T12:00:00Z'));
  });
});

describe('qualifiesForReferralReward', () => {
  it('needs the first order to clear 60 $ before tax and delivery', () => {
    expect(qualifiesForReferralReward(59.99, rates())).toBe(false);
    expect(qualifiesForReferralReward(60, rates())).toBe(true);
    expect(qualifiesForReferralReward(120, rates())).toBe(true);
  });

  it('measures the subtotal, so tax and delivery cannot push an order over the line', () => {
    // A 55 $ basket reaches 63,20 $ once tax and delivery are added. The brief
    // says the floor is on the goods, and this is where that is enforced.
    expect(qualifiesForReferralReward(55, rates())).toBe(false);
  });
});

describe('liveBalance', () => {
  const earn = (points: number, on: string, orderId = `earn-${on}`, expires = `${Number(on.slice(0, 4)) + 1}${on.slice(4)}`) => ({
    points,
    reason: 'order_delivered',
    orderId,
    createdAt: `${on}T12:00:00Z`,
    expiresAt: `${expires}T12:00:00Z`,
  });
  const spend = (points: number, on: string, orderId = `spend-${on}`) => ({
    points: -points,
    reason: 'redeemed',
    orderId,
    createdAt: `${on}T12:00:00Z`,
    expiresAt: null,
  });
  const giveBack = (points: number, on: string, orderId: string) => ({
    points,
    reason: 'order_refunded',
    orderId,
    createdAt: `${on}T12:00:00Z`,
    expiresAt: null,
  });
  const takeBack = (points: number, on: string, orderId: string) => ({ ...giveBack(-points, on, orderId) });
  const at = (day: string) => new Date(`${day}T12:00:00Z`);

  it('is the plain sum while nothing has expired', () => {
    expect(liveBalance([earn(100, '2026-01-10'), spend(30, '2026-02-01')], at('2026-03-01'))).toBe(70);
  });

  it('does not go negative once points that were partly spent expire', () => {
    // The bug: earn 100, spend 50, and a year later the sum read −50.
    const ledger = [earn(100, '2026-01-10'), spend(50, '2026-02-01')];
    expect(liveBalance(ledger, at('2027-01-11'))).toBe(0);
  });

  it('loses only what was left unspent when a lot expires', () => {
    const ledger = [earn(100, '2026-01-10'), earn(80, '2026-06-01'), spend(120, '2026-07-01')];
    // The 120 came from the January points first (100), then 20 from June's.
    expect(liveBalance(ledger, at('2026-12-01'))).toBe(60);
    expect(liveBalance(ledger, at('2027-01-11'))).toBe(60); // January lot expired — it was all spent
    expect(liveBalance(ledger, at('2027-06-02'))).toBe(0); // June lot expired with 60 left in it
  });

  it('spends the points closest to expiring first', () => {
    const ledger = [earn(50, '2026-01-10'), earn(50, '2026-03-10'), spend(50, '2026-04-01')];
    expect(liveBalance(ledger, at('2027-01-11'))).toBe(50); // the March lot survives the January expiry
  });

  it('cannot spend points that had already expired at the time', () => {
    const ledger = [earn(100, '2025-01-10'), earn(40, '2026-02-01'), spend(40, '2026-03-01')];
    expect(liveBalance(ledger, at('2026-03-02'))).toBe(0);
  });

  it('gives cancelled points back to the lots they came from, with their own expiry', () => {
    const ledger = [
      earn(100, '2026-01-10'),
      spend(100, '2026-12-01', 'order-x'),
      giveBack(100, '2026-12-02', 'order-x'),
    ];
    expect(liveBalance(ledger, at('2026-12-03'))).toBe(100);
    // Returned to the January lot, so they still lapse in January — they did not become points that never expire.
    expect(liveBalance(ledger, at('2027-01-11'))).toBe(0);
  });

  it('takes a refunded order’s points back from that order first', () => {
    const ledger = [
      earn(100, '2026-01-10', 'order-a'),
      earn(60, '2026-05-10', 'order-b'),
      takeBack(60, '2026-05-20', 'order-b'),
    ];
    expect(liveBalance(ledger, at('2026-06-01'))).toBe(100);
    // Order A's points are intact, and expire on their own date.
    expect(liveBalance(ledger, at('2027-01-11'))).toBe(0);
  });

  it('carries a debt when a refunded order’s points were already spent, and repays it from the next ones', () => {
    const ledger = [
      earn(100, '2026-01-10', 'order-a'),
      spend(100, '2026-02-01'),
      takeBack(100, '2026-03-01', 'order-a'),
    ];
    expect(liveBalance(ledger, at('2026-03-02'))).toBe(-100);
    expect(liveBalance([...ledger, earn(150, '2026-04-01')], at('2026-04-02'))).toBe(50);
  });

  it('reads a credit and a debit at the same instant as credit first', () => {
    const sameMoment = '2026-05-01';
    expect(liveBalance([spend(20, sameMoment), earn(50, sameMoment)], at('2026-05-02'))).toBe(30);
  });
});
