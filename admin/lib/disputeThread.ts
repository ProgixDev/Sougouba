import type { DisputeMessage, Order } from './types';

type OrderDispute = NonNullable<Order['dispute']>;

/** Sougouba has decided: nothing more can be added, by anyone. */
export function isDisputeSettled(dispute: OrderDispute): boolean {
  return dispute.status === 'resolved' || dispute.status === 'rejected';
}

/**
 * A dispute's thread, oldest first: what the server sends, or — from a server
 * older than the thread — each side's first words, which is all it keeps.
 */
export function disputeMessagesOf(dispute: OrderDispute): DisputeMessage[] {
  if (dispute.messages) return dispute.messages;
  const thread: DisputeMessage[] = [
    { id: 'opened', author: 'customer', kind: 'message', addressedTo: null, body: dispute.message, attachments: [], createdAt: dispute.openedAt },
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
