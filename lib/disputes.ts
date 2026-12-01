import type {
  CourierIssueReason,
  DisputeMessage,
  DisputeReason,
  Order,
  OrderDispute,
  ShopIssue,
  ShopIssueMessage,
  ShopIssueReason,
} from '@/data/types';
import type { MessageKey, TFunction } from '@/lib/i18n';

/**
 * The reasons a shopper can pick, in the order they are offered.
 *
 * Ordered by how often they actually happen in grocery delivery — a missing item
 * is the common case and belongs first, "Autre" last because a list that opens
 * with an escape hatch gets nothing but escape hatches. That ordering is
 * editorial and stays here; the words are `domain.disputeReason.*`.
 */
export const disputeReasons: DisputeReason[] = [
  'missing_items',
  'wrong_order',
  'quality',
  'late',
  'other',
];

/**
 * The key naming a reason.
 *
 * The old lookup fell back to "Autre" for an unrecognised reason. There is no
 * fallback now because there is no longer a way to miss: `DisputeReason` is a
 * closed union and an unhandled member is a missing catalogue key, caught by
 * `tsc` rather than shown to a shopper as the wrong reason.
 */
export function disputeReasonKey(reason: DisputeReason): MessageKey {
  return `domain.disputeReason.${reason}` as MessageKey;
}

/**
 * Whether an order can still be reported on.
 *
 * Only once it has been delivered: while an order is in flight the status
 * timeline is the answer to "where is it?", and a dispute raised against a shop
 * still packing the bag is a support ticket about nothing.
 *
 * ⚠️ This is the server's rule (`disputableOrder` in the API), and has to stay
 * it. It used to be wider — a cancelled order kept the button — and the form it
 * opened was refused on sending: the shopper wrote their complaint and got an
 * error. A cancelled order is refunded without anyone asking; what is left to
 * say about one goes to support (`canAskSupportAbout`).
 */
export function canOpenDispute(order: Order): boolean {
  if (order.dispute) return false;
  return order.status === 'delivered';
}

/**
 * Whether the order's screen offers the way to support.
 *
 * A cancelled order has no dispute to open and nothing to rate, and it is the
 * one where money is on the shopper's mind — a refund not yet seen on the card,
 * a cancellation they did not ask for. The assistant knows the order and the
 * refund rules, and hands over to a person when asked.
 */
export function canAskSupportAbout(order: Order): boolean {
  return order.status === 'cancelled';
}

/**
 * Whether the shopper can still rate this order: delivered, and not rated yet.
 * A cancelled order has nothing to rate — what went wrong there is for support.
 */
export function canReview(order: Order): boolean {
  return order.status === 'delivered' && !order.review;
}

/**
 * One line for a list row — what the merchant sees before opening the ticket.
 *
 * Takes `t` rather than returning a `Message` because it *composes*: the
 * answered form interpolates an already-translated reason, and i18n-js resolves
 * one message per call, so the inner one has to be rendered first. The whole
 * sentence is a single key rather than a reason with " · répondu" appended, so a
 * language can reorder it or use its own separator.
 */
export function disputeSummary(t: TFunction, dispute: OrderDispute): string {
  const reason = t(disputeReasonKey(dispute.reason));
  return dispute.status !== 'open' ? t('domain.dispute.answered', { reason }) : reason;
}

// ── the thread ──────────────────────────────────────────────────────────────

/** Three photos a message: enough to show a problem, few enough to be looked at. */
export const MAX_DISPUTE_PHOTOS = 3;

/** Sougouba has decided: nothing more can be added, by anyone. */
export function isDisputeSettled(dispute: OrderDispute): boolean {
  return dispute.status === 'resolved' || dispute.status === 'rejected';
}

/**
 * A dispute's thread, oldest first.
 *
 * The server sends it (`messages`). A server older than the thread sends only
 * each side's first words, and the thread is rebuilt from those — so a screen
 * draws one thing either way, and a build that reaches a phone before the
 * server catches up shows what there is rather than nothing.
 */
export function disputeMessagesOf(dispute: OrderDispute): DisputeMessage[] {
  if (dispute.messages) return dispute.messages;
  const thread: DisputeMessage[] = [
    {
      id: 'opened',
      author: 'customer',
      kind: 'message',
      addressedTo: null,
      body: dispute.message,
      attachments: [],
      createdAt: dispute.openedAt,
    },
  ];
  if (dispute.merchantReply) {
    thread.push({
      id: 'answered',
      author: 'merchant',
      kind: 'message',
      addressedTo: null,
      body: dispute.merchantReply,
      attachments: [],
      createdAt: dispute.answeredAt ?? dispute.openedAt,
    });
  }
  return thread;
}

/** The badge's key for a dispute's state. `rejected` has its own: a refused claim is not a pending one. */
export function disputeStatusKey(dispute: OrderDispute): MessageKey {
  return `domain.disputeThread.status.${dispute.status}` as MessageKey;
}

// ── the courier's side ──────────────────────────────────────────────────────

/**
 * What a courier can flag, in the order these happen on the road.
 *
 * Nobody home is far and away the common case, so it leads. "Autre" is last for
 * the same reason it is last in `disputeReasons`: a list that opens with an
 * escape hatch collects nothing but escape hatches.
 */
export const courierIssueReasons: CourierIssueReason[] = [
  'customer_absent',
  'wrong_address',
  'access_problem',
  'shop_not_ready',
  'order_incomplete',
  'other',
];

export function courierIssueKey(reason: CourierIssueReason): MessageKey {
  return `domain.courierIssueReason.${reason}` as MessageKey;
}

/**
 * Whether the courier can still flag this run.
 *
 * The mirror image of `canOpenDispute`: a courier reports *during* the run,
 * because the whole point is that something is blocking them right now. Once the
 * order is delivered there is nothing left to unblock, and one report per run —
 * a second would overwrite the first.
 */
export function canReportIssue(order: Order): boolean {
  if (order.courierIssue) return false;
  return order.status === 'ready' || order.status === 'out_for_delivery';
}

// ── the shop's side ─────────────────────────────────────────────────────────

/**
 * What a shop can report to Sougouba on an order, in the order these happen
 * behind a counter: a bag that is ready and nobody to carry it leads by a
 * distance. "Autre" last, as everywhere.
 */
export const shopIssueReasons: ShopIssueReason[] = ['courier_late', 'courier_conduct', 'customer', 'payment', 'other'];

export function shopIssueKey(reason: ShopIssueReason): MessageKey {
  return `domain.shopIssueReason.${reason}` as MessageKey;
}

/**
 * Whether the shop can report this order.
 *
 * At any stage — a refund is contested days after the delivery — but once per
 * order: a second would overwrite what Sougouba is reading. `shopIssue` is
 * `null` when the shop has reported nothing and *absent* when the server is
 * older than the feature, in which case there is nowhere to send a report and
 * no button should promise one.
 */
export function canReportShopIssue(order: Order): boolean {
  return order.shopIssue === null;
}

/**
 * The conversation on a shop's report, oldest first: as the server sends it,
 * or — from a server older than the conversation — the two ends a report
 * always had, what the shop wrote and the answer it was closed with.
 */
export function shopIssueThread(issue: ShopIssue): ShopIssueMessage[] {
  if (issue.messages?.length) return issue.messages;
  return [
    { id: 'report', author: 'shop', body: issue.message, at: issue.at },
    ...(issue.resolution && issue.resolvedAt
      ? [{ id: 'resolution', author: 'admin' as const, body: issue.resolution, at: issue.resolvedAt, closing: true }]
      : []),
  ];
}

/**
 * Whether the shop can add a message to its report: while it is open, and only
 * with a server that keeps the conversation (it then sends `messages`).
 */
export function canReplyToShopIssue(issue: ShopIssue | null | undefined): boolean {
  return Boolean(issue && issue.status === 'open' && issue.messages);
}
