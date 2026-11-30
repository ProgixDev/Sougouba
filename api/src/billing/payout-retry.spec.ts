import { describe, expect, it, vi } from 'vitest';

import type { ConfigService } from '@nestjs/config';
import type { Db } from '../db/client.js';
import type { MailService } from '../mail/mail.service.js';
import { isInsufficientFunds, type PaymentsService } from '../orders/payments.service.js';
import type { MerchantPayoutsService } from './merchant-payouts.service.js';
import { PayoutRetryService } from './payout-retry.service.js';
import type { PayoutsService } from './payouts.service.js';

describe('isInsufficientFunds', () => {
  it("recognises Stripe's code, and its sentence when the code is lost", () => {
    expect(isInsufficientFunds({ code: 'balance_insufficient' })).toBe(true);
    expect(isInsufficientFunds({ raw: { code: 'balance_insufficient' } })).toBe(true);
    expect(isInsufficientFunds(new Error('You have insufficient available funds in your Stripe account.'))).toBe(true);
  });

  it('leaves every other refusal alone', () => {
    expect(isInsufficientFunds({ code: 'account_invalid' })).toBe(false);
    expect(isInsufficientFunds(new Error('card_declined'))).toBe(false);
    expect(isInsufficientFunds(null)).toBe(false);
  });
});

describe('PayoutRetryService.retry — what the balance now covers', () => {
  function service(availableCad: number) {
    const payouts = {
      refusedForFunds: vi.fn().mockResolvedValue([{ courierId: 'courier-1', amountCad: 45.78 }]),
      runBatch: vi.fn().mockResolvedValue({}),
    };
    const merchantPayouts = {
      refusedForFunds: vi.fn().mockResolvedValue([{ vendorId: 'shop-1', name: "Saveurs d'Afrique", amountCad: 873.64 }]),
      runBatch: vi.fn().mockResolvedValue({}),
    };
    const payments = { isConfigured: true, balanceCad: vi.fn().mockResolvedValue({ availableCad, pendingCad: 0 }) };
    const retry = new PayoutRetryService(
      payouts as unknown as PayoutsService,
      merchantPayouts as unknown as MerchantPayoutsService,
      payments as unknown as PaymentsService,
      {} as MailService,
      {} as Db,
      { get: () => undefined } as unknown as ConfigService<never, true>
    );
    return { retry, payouts, merchantPayouts };
  }

  it('pays the courier the balance covers, and leaves the shop it does not', async () => {
    const { retry, payouts, merchantPayouts } = service(100);
    await expect(retry.retry('hourly')).resolves.toEqual({ couriers: 1, shops: 0 });
    expect(payouts.runBatch).toHaveBeenCalledWith({ trigger: 'schedule', onlyCourierIds: ['courier-1'] });
    expect(merchantPayouts.runBatch).not.toHaveBeenCalled();
  });

  it('pays everyone once the balance covers them all', async () => {
    const { retry, payouts, merchantPayouts } = service(1000);
    await expect(retry.retry('balance')).resolves.toEqual({ couriers: 1, shops: 1 });
    expect(payouts.runBatch).toHaveBeenCalledWith({ trigger: 'schedule', onlyCourierIds: ['courier-1'] });
    expect(merchantPayouts.runBatch).toHaveBeenCalledWith({ trigger: 'schedule', onlyVendorIds: ['shop-1'] });
  });

  it('sends nothing Stripe would refuse again', async () => {
    const { retry, payouts, merchantPayouts } = service(10);
    await expect(retry.retry('hourly')).resolves.toEqual({ couriers: 0, shops: 0 });
    expect(payouts.runBatch).not.toHaveBeenCalled();
    expect(merchantPayouts.runBatch).not.toHaveBeenCalled();
  });

  it('answers a burst of balance events once', async () => {
    const { retry, payouts } = service(1000);
    await retry.retry('balance');
    await expect(retry.retry('balance')).resolves.toBeNull();
    expect(payouts.runBatch).toHaveBeenCalledTimes(1);
  });
});
