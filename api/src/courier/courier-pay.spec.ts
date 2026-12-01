import { describe, expect, it } from 'vitest';

import {
  BASE_FARE_CAD,
  courierEarnings,
  courierFare,
  courierRatesOf,
  earningsOnFare,
  generateDeliveryPin,
  legDurationMin,
  pinMatches,
  VEHICLE_SPEED_KMH,
  pickupLegPay,
  legMinutes,
  paidPickupKm,
  MAX_PAID_PICKUP_KM,
} from './courier-pay.js';

describe('courierFare', () => {
  it('is a flat pickup fee plus a rate per kilometre', () => {
    expect(courierFare(0)).toBe(3.5);
    expect(courierFare(5)).toBe(8);
    expect(courierFare(2.5)).toBe(5.75);
  });

  it('treats a negative distance as zero rather than paying backwards', () => {
    expect(courierFare(-5)).toBe(BASE_FARE_CAD);
  });
});

describe('courierEarnings', () => {
  it('passes the tip through untouched, on top of the fare', () => {
    // The tip is not revenue the platform touches — it carries no commission,
    // which is why it is added rather than folded into the fare.
    expect(courierEarnings(5, 3)).toBe(11);
    expect(courierEarnings(5)).toBe(8);
  });

  it('ignores a negative tip', () => {
    expect(courierEarnings(5, -10)).toBe(8);
  });
});

describe('legDurationMin', () => {
  it('uses city speeds, not spec-sheet speeds', () => {
    // A car is barely faster than a scooter across Montréal once parking and
    // lights are counted.
    expect(VEHICLE_SPEED_KMH.car).toBeLessThan(VEHICLE_SPEED_KMH.scooter);
    expect(legDurationMin(5, 'bike')).toBe(20);
    expect(legDurationMin(5, 'scooter')).toBe(12);
    expect(legDurationMin(5, 'car')).toBe(14);
  });

  it('never returns zero — arriving instantly reads as broken', () => {
    expect(legDurationMin(0, 'car')).toBe(1);
    expect(legDurationMin(0.01, 'car')).toBe(1);
    expect(legDurationMin(-5, 'bike')).toBe(1);
  });
});

describe('generateDeliveryPin', () => {
  it('is always four digits, zero-padded', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateDeliveryPin()).toMatch(/^\d{4}$/);
    }
  });

  it('is not derived from anything — two PINs in a row differ', () => {
    // The property the mock's PIN lacked. `data/delivery.ts` derived it from
    // the order id and admitted in its own comment that "anyone holding the
    // order can compute it" — but the order id travels in URLs, push payloads
    // and the merchant's dashboard, so it proved nothing about who was at the
    // door. 200 draws collapsing to a handful of values would mean the entropy
    // is gone.
    const drawn = new Set(Array.from({ length: 200 }, generateDeliveryPin));
    expect(drawn.size).toBeGreaterThan(100);
  });
});

describe('pinMatches', () => {
  it('accepts the right PIN and rejects everything else', () => {
    expect(pinMatches('0427', '0427')).toBe(true);
    expect(pinMatches('0427', '0428')).toBe(false);
    expect(pinMatches('0427', '')).toBe(false);
    expect(pinMatches('0427', '04270')).toBe(false);
  });

  it('does not treat a leading-zero PIN as a number', () => {
    // `String(pin) === String(provided)` is the whole comparison, so "0427"
    // never collapses to 427.
    expect(pinMatches('0427', '427')).toBe(false);
  });
});

describe('the rates the back office sets', () => {
  const rates = courierRatesOf({ courierBaseFareCad: '4.00', courierPerKmCad: '1.00', courierPerMinCad: '0.25' });

  it('prices a run on its kilometres and its minutes', () => {
    // 4.00 + 6 × 1.00 + 20 × 0.25
    expect(courierFare(6, 20, rates)).toBe(15);
    expect(courierEarnings(6, 2, 20, rates)).toBe(17);
  });

  it('keeps each default for a rate that cannot be read', () => {
    expect(courierRatesOf({})).toEqual({ baseFareCad: 3.5, perKmCad: 0.9, perMinCad: 0 });
    expect(courierRatesOf({ courierPerKmCad: 'abc', courierPerMinCad: null }).perKmCad).toBe(0.9);
  });

  it('pays a fare already decided, plus the tip', () => {
    expect(earningsOnFare(10.17, 3)).toBe(13.17);
    expect(earningsOnFare(10.17)).toBe(10.17);
    expect(earningsOnFare(10.17, -5)).toBe(10.17);
  });
});

describe('the leg to the shop', () => {
  const rates = courierRatesOf({ courierBaseFareCad: '4.00', courierPerKmCad: '1.00', courierPerMinCad: '0.25' });

  it('pays its kilometres at the fare’s own rate, without the flat part', () => {
    // 3 km × 0,90 $ — the courier 3 km from a shop 5 km from its customer is paid for 8.
    expect(pickupLegPay(3)).toBe(2.7);
    expect(round2(courierFare(5) + pickupLegPay(3))).toBe(10.7);
  });

  it('pays its minutes too, once a minute has a price', () => {
    // 3 × 1.00 + 8 × 0.25
    expect(pickupLegPay(3, 8, rates)).toBe(5);
  });

  it('pays nothing for a courier already at the counter, and never a negative leg', () => {
    expect(pickupLegPay(0)).toBe(0);
    expect(pickupLegPay(-2, -5, rates)).toBe(0);
  });

  it('stops at 5 km: a courier 15 km away costs what one 5 km away does', () => {
    expect(MAX_PAID_PICKUP_KM).toBe(5);
    // 5 km × 0,90 $, however far past it.
    expect(pickupLegPay(5)).toBe(4.5);
    expect(pickupLegPay(5.01)).toBe(4.5);
    expect(pickupLegPay(15)).toBe(4.5);
    expect(paidPickupKm(3)).toBe(3);
    expect(paidPickupKm(15)).toBe(5);
  });

  it('cuts the minutes of a longer leg in the same proportion', () => {
    // 15 km in 30 min is paid as 5 km in 10: 5 × 1.00 + 10 × 0.25.
    expect(pickupLegPay(15, 30, rates)).toBe(7.5);
    expect(pickupLegPay(5, 10, rates)).toBe(7.5);
  });

  it('takes Mapbox’s minutes for a car, the vehicle’s speed for a bike or when there are none', () => {
    expect(legMinutes(3, 'car', 9)).toBe(9);
    expect(legMinutes(3, 'bike', 9)).toBe(12);
    expect(legMinutes(3, 'car', null)).toBe(8);
  });
});

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
