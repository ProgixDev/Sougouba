import type { Order } from '@/data/types';

/**
 * What the shop should call the person who placed an order: the name the order
 * was placed under.
 *
 * `null` means there is none to show — an account deleted since keeps its
 * orders, without a name — and the screen supplies
 * `t('common.genericCustomer')`, because the fallback is copy and this module
 * deals in data. An empty name is no name: it would print as a blank where the
 * customer goes.
 */
export function customerName(order: Order): string | null {
  return order.customerName?.trim() || null;
}
