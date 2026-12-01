import type { CustomerCancelReason, HandoverReason, Order, RunReleaseReason } from '@/data/types';
import type { MessageKey } from '@/lib/i18n';

/**
 * Ending an order early, from each side that can.
 *
 * The lists are the API's own (`CUSTOMER_CANCEL_REASONS`, `RELEASE_REASONS`):
 * a code added there needs its label here, and the server refuses one it does
 * not know. The rules below decide who gets a button; the server decides again
 * who is allowed, so a button shown a second too late is refused cleanly.
 */

export const customerCancelReasons: CustomerCancelReason[] = [
  'changed_mind',
  'ordered_by_mistake',
  'wrong_address',
  'wrong_items',
  'too_long',
  'other',
];

export function customerCancelReasonKey(reason: CustomerCancelReason): MessageKey {
  return `domain.cancelReason.${reason}` as MessageKey;
}

/**
 * The shopper may cancel only while the shop has not answered. Once it is
 * accepted someone has started preparing it, and that is a conversation with
 * support rather than a button.
 */
export function canCustomerCancel(order: Order): boolean {
  return order.status === 'pending';
}

/**
 * The shop may cancel while it still holds the bag: until it marks the order
 * ready. From there a courier is on the way to it, or carrying it, and ending
 * the order is the back office's to decide — the shop reports the problem
 * (`canReportShopIssue`) instead.
 *
 * ⚠️ The server's rule (`canCancelAs(status, 'merchant')` in the API). The
 * screen used to offer the button on every order in flight, and the server
 * refused it on a ready one.
 */
export function canMerchantCancel(order: Order): boolean {
  return order.status === 'pending' || order.status === 'confirmed' || order.status === 'preparing';
}

/**
 * Whether the shopper is offered « Je n’ai pas reçu ma commande ».
 *
 * Only on an order the courier has, once it is late — the server says from
 * when (`notReceivedFrom`), so the button never appears before the route
 * behind it would accept. Said once: after that the screen shows that the
 * team has it.
 */
export function canReportNotReceived(order: Order, now: number = Date.now()): boolean {
  const delivery = order.delivery;
  if (order.status !== 'out_for_delivery' || !delivery?.notReceivedFrom || delivery.customerReportedAt) return false;
  return now >= Date.parse(delivery.notReceivedFrom);
}

export const runReleaseReasons: RunReleaseReason[] = ['vehicle_problem', 'too_far', 'shop_delay', 'personal', 'other'];

export function runReleaseReasonKey(reason: RunReleaseReason): MessageKey {
  return `domain.releaseReason.${reason}` as MessageKey;
}

/**
 * A courier may hand a run back until they have picked it up. After that the
 * bag is in their hands and there is nobody to hand it back to — the "report a
 * problem" screen is the way out, and a person decides.
 */
export function canReleaseRun(order: Order): boolean {
  return order.status === 'ready' && Boolean(order.delivery) && !order.delivery?.pickedUpAt;
}

/** Why a courier who has the order cannot go on, in the order they are offered. Labels: `domain.handoverReason.*`. */
export const handoverReasons: HandoverReason[] = ['breakdown', 'accident', 'other'];

export function handoverReasonKey(reason: HandoverReason): MessageKey {
  return `domain.handoverReason.${reason}` as MessageKey;
}

/**
 * A courier who has picked the order up and cannot deliver it — a breakdown,
 * an accident — says so, once. Before the pickup the run is simply handed
 * back (`canReleaseRun`); here the goods are in their hands, so Sougouba sends
 * another courier to collect them, or cancels the order.
 */
export function canRequestHandover(order: Order): boolean {
  return order.status === 'out_for_delivery' && Boolean(order.delivery?.pickedUpAt) && !order.delivery?.handoverRequestedAt;
}

/** "Cancelled by …", as one line. Falls back to a plain "cancelled" on an order that never recorded who. */
export function cancelledByKey(order: Order): MessageKey {
  const by = order.cancellation?.by;
  // The system has two timers; the reason says which one gave up.
  if (by === 'system' && order.cancellation?.reason === 'shop_no_response') return 'domain.cancelledBy.shopNoResponse';
  return (by ? `domain.cancelledBy.${by}` : 'domain.cancelledBy.unknown') as MessageKey;
}

/** The shopper's reason as a label, when the cancellation carries one the app knows. */
export function cancellationReasonKey(order: Order): MessageKey | null {
  const reason = order.cancellation?.reason;
  if (!reason || order.cancellation?.by !== 'customer') return null;
  return (customerCancelReasons as string[]).includes(reason) ? customerCancelReasonKey(reason as CustomerCancelReason) : null;
}
