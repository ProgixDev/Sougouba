import { describe, expect, it } from 'vitest';

import { authorized, usersOf } from './revenuecat-webhook.controller.js';
import { MERCHANT_ENTITLEMENT, storeSubscriptionFrom, type RcSubscriber } from './revenuecat.client.js';

const NOW = new Date('2027-01-15T12:00:00Z');
const PRODUCT = 'ca.sougouba.app.merchant.monthly';

/** A subscriber holding the merchant subscription, with whatever the store says about it. */
const subscriber = (over: Record<string, unknown> = {}): RcSubscriber => ({
  entitlements: { [MERCHANT_ENTITLEMENT]: { expires_date: '2027-02-01T00:00:00Z', product_identifier: PRODUCT } },
  subscriptions: {
    [PRODUCT]: {
      store: 'app_store',
      expires_date: '2027-02-01T00:00:00Z',
      grace_period_expires_date: null,
      unsubscribe_detected_at: null,
      billing_issues_detected_at: null,
      refunded_at: null,
      is_sandbox: false,
      price: { amount: 69.99, currency: 'CAD' },
      ...over,
    },
  },
});

describe('a store subscription, as the shop’s subscription', () => {
  it('is none for a merchant who never bought it in the app', () => {
    expect(storeSubscriptionFrom(undefined, NOW)).toBeNull();
    expect(storeSubscriptionFrom({ entitlements: {}, subscriptions: {} }, NOW)).toBeNull();
  });

  it('is active while the month paid for runs, with what the store charges', () => {
    expect(storeSubscriptionFrom(subscriber(), NOW)).toEqual({
      source: 'app_store',
      status: 'active',
      currentPeriodEnd: '2027-02-01T00:00:00Z',
      cancelAt: null,
      priceCad: 69.99,
      sandbox: false,
    });
  });

  it('runs to the end of the month once renewal is turned off', () => {
    const read = storeSubscriptionFrom(subscriber({ unsubscribe_detected_at: '2027-01-10T00:00:00Z' }), NOW);
    expect(read).toMatchObject({ status: 'active', cancelAt: '2027-02-01T00:00:00Z' });
  });

  it('is overdue, not ended, while a failed renewal is being retried', () => {
    // In Apple's billing grace: still paid up as far as the store is concerned.
    expect(
      storeSubscriptionFrom(
        subscriber({
          expires_date: '2027-01-14T00:00:00Z',
          grace_period_expires_date: '2027-01-20T00:00:00Z',
          billing_issues_detected_at: '2027-01-14T00:00:00Z',
        }),
        NOW
      )?.status
    ).toBe('past_due');
    // Past it, and still retrying: overdue — the back office's grace decides the rest.
    expect(
      storeSubscriptionFrom(
        subscriber({ expires_date: '2027-01-01T00:00:00Z', billing_issues_detected_at: '2027-01-01T00:00:00Z' }),
        NOW
      )?.status
    ).toBe('past_due');
  });

  it('is ended once it lapses, is cancelled, or refunded', () => {
    expect(storeSubscriptionFrom(subscriber({ expires_date: '2027-01-01T00:00:00Z' }), NOW)?.status).toBe('canceled');
    expect(
      storeSubscriptionFrom(
        subscriber({
          expires_date: '2027-01-01T00:00:00Z',
          billing_issues_detected_at: '2027-01-01T00:00:00Z',
          unsubscribe_detected_at: '2027-01-02T00:00:00Z',
        }),
        NOW
      )?.status
    ).toBe('canceled');
    expect(
      storeSubscriptionFrom(subscriber({ expires_date: '2027-01-01T00:00:00Z', refunded_at: '2027-01-05T00:00:00Z' }), NOW)
        ?.status
    ).toBe('canceled');
  });

  it('is ended by a refund at once, before the month paid for is over', () => {
    expect(storeSubscriptionFrom(subscriber({ refunded_at: '2027-01-14T00:00:00Z' }), NOW)).toMatchObject({
      status: 'canceled',
      cancelAt: null,
    });
  });

  it('says Google Play, and flags a test purchase', () => {
    expect(storeSubscriptionFrom(subscriber({ store: 'play_store', is_sandbox: true }), NOW)).toMatchObject({
      source: 'play_store',
      sandbox: true,
    });
  });

  it('ignores what was not bought in a store — a promotional grant', () => {
    expect(storeSubscriptionFrom(subscriber({ store: 'promotional' }), NOW)).toBeNull();
  });

  it('leaves the price out when the store charges in another currency', () => {
    expect(storeSubscriptionFrom(subscriber({ price: { amount: 49.99, currency: 'USD' } }), NOW)?.priceCad).toBeNull();
  });
});

describe('who a RevenueCat event is about', () => {
  const A = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const B = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

  it('is every Sougouba user it names, once each, and no anonymous id', () => {
    expect(
      usersOf({ app_user_id: A, original_app_user_id: '$RCAnonymousID:abc', aliases: [A.toUpperCase(), '$RCAnonymousID:abc'] })
    ).toEqual([A]);
  });

  it('is both sides of a transfer', () => {
    expect(usersOf({ type: 'TRANSFER', transferred_from: [A], transferred_to: [B] })).toEqual([A, B]);
  });

  it('is nobody for RevenueCat’s test event', () => {
    expect(usersOf({ type: 'TEST', app_user_id: 'test_user' })).toEqual([]);
    expect(usersOf(undefined)).toEqual([]);
  });
});

describe('the webhook’s Authorization header', () => {
  it('is accepted as set, with or without Bearer', () => {
    expect(authorized('s3cret', 's3cret')).toBe(true);
    expect(authorized('Bearer s3cret', 's3cret')).toBe(true);
  });

  it('is refused when missing or different', () => {
    expect(authorized(undefined, 's3cret')).toBe(false);
    expect(authorized('s3cre', 's3cret')).toBe(false);
    expect(authorized('Bearer other!', 's3cret')).toBe(false);
  });
});
