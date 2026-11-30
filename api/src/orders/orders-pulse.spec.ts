import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import { ordersPulse, type PulseRow } from './orders-pulse.js';
import { OrdersService } from './orders.service.js';

const row = (id: string, status: string, created_at = '2026-11-29T12:00:00.000Z'): PulseRow => ({ id, status, created_at });

describe('a shop’s order queue, as its pulse', () => {
  it('counts what waits for an answer and what is in progress', () => {
    const pulse = ordersPulse([row('a', 'pending'), row('b', 'preparing'), row('c', 'pending'), row('d', 'out_for_delivery')]);
    expect(pulse).toMatchObject({ waiting: 2, active: 4 });
  });

  it('names when the newest waiting order was placed — not the newest order of all', () => {
    const pulse = ordersPulse([
      row('a', 'pending', '2026-11-29T12:00:00.000Z'),
      row('b', 'pending', '2026-11-29T12:07:00.000Z'),
      // Placed later still, but already accepted: not waiting.
      row('c', 'confirmed', '2026-11-29T12:30:00.000Z'),
    ]);
    expect(pulse.newestWaitingAt).toBe('2026-11-29T12:07:00.000Z');
  });

  it('is quiet for an empty queue', () => {
    expect(ordersPulse([])).toMatchObject({ waiting: 0, newestWaitingAt: null, active: 0 });
  });
});

describe('the signature', () => {
  const queue = [row('a', 'pending'), row('b', 'preparing')];
  const signature = ordersPulse(queue).signature;

  it('is the same for the same queue, whatever order the rows come back in', () => {
    expect(ordersPulse([...queue].reverse()).signature).toBe(signature);
    expect(ordersPulse(queue.map((r) => ({ ...r }))).signature).toBe(signature);
  });

  it('changes when an order joins the queue', () => {
    expect(ordersPulse([...queue, row('c', 'pending')]).signature).not.toBe(signature);
  });

  it('changes when an order leaves it', () => {
    expect(ordersPulse([queue[0]]).signature).not.toBe(signature);
  });

  it('changes when an order moves a step', () => {
    expect(ordersPulse([row('a', 'confirmed'), row('b', 'preparing')]).signature).not.toBe(signature);
  });

  it('changes when one order leaves as another arrives — the count alone would not say so', () => {
    expect(ordersPulse([row('a', 'pending'), row('c', 'preparing')]).signature).not.toBe(signature);
  });

  it('is short, and the same for every empty queue', () => {
    expect(signature).toMatch(/^[0-9a-f]{16}$/);
    expect(ordersPulse([]).signature).toBe(ordersPulse([]).signature);
    expect(ordersPulse([]).signature).not.toBe(signature);
  });
});

describe('the pulse, read for a merchant', () => {
  /** A database that answers the one read the pulse makes, and records how it was asked. */
  function service(shop: { id: string; orders: PulseRow[] } | null) {
    const asked: unknown[][] = [];
    const q = {
      select: (...args: unknown[]) => (asked.push(['select', ...args]), q),
      eq: (...args: unknown[]) => (asked.push(['eq', ...args]), q),
      not: (...args: unknown[]) => (asked.push(['not', ...args]), q),
      maybeSingle: () => Promise.resolve({ data: shop, error: null }),
    };
    const from = vi.fn((_table: string) => q);
    // Only the database is touched: the eight other collaborators are never reached.
    const unused = {} as never;
    const orders = new OrdersService({ from } as unknown as Db, unused, unused, unused, unused, unused, unused, unused, unused, unused);
    return { orders, from, asked };
  }

  it('is one read: the caller’s shop with its orders in progress', async () => {
    const h = service({ id: 'shop-1', orders: [row('a', 'pending'), row('b', 'preparing')] });
    await expect(h.orders.vendorOrdersPulse('user-1')).resolves.toMatchObject({ waiting: 1, active: 2 });

    expect(h.from).toHaveBeenCalledTimes(1);
    expect(h.from).toHaveBeenCalledWith('vendors');
    // The shop is found by its owner — a merchant cannot ask about another's — and the
    // finished orders are left out of the embedded list, not out of the shops.
    expect(h.asked).toEqual([
      ['select', 'id, orders(id, status, created_at)'],
      ['eq', 'owner_id', 'user-1'],
      ['not', 'orders.status', 'in', '("delivered","cancelled")'],
    ]);
  });

  it('is a quiet pulse for a shop with nothing in progress', async () => {
    const h = service({ id: 'shop-1', orders: [] });
    await expect(h.orders.vendorOrdersPulse('user-1')).resolves.toMatchObject({ waiting: 0, active: 0, newestWaitingAt: null });
  });

  it('refuses an account that owns no shop', async () => {
    await expect(service(null).orders.vendorOrdersPulse('user-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
