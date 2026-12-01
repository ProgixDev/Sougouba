import { ForbiddenException } from '@nestjs/common';

import { both } from '../common/i18n/bilingual.js';

/**
 * Who is entitled to move an order, enforced server-side.
 *
 * The mobile app already encodes this in `lib/orderStatus.ts` — but there it
 * decides *who gets a button*, which is a UI question. The same table asked as
 * an authorization question is what stops a merchant marking their own order
 * delivered without a courier ever touching it, or a courier confirming an
 * order the shop has not finished packing.
 */
export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
  'cancelled',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * A status as it reads inside a sentence, French then English: « une commande
 * prête », "an order that is ready". The French agrees with « commande ».
 */
const STATUS_WORDS: Record<OrderStatus, readonly [fr: string, en: string]> = {
  pending: ['en attente', 'pending'],
  confirmed: ['acceptée', 'confirmed'],
  preparing: ['en préparation', 'preparing'],
  ready: ['prête', 'ready'],
  out_for_delivery: ['en livraison', 'out for delivery'],
  delivered: ['livrée', 'delivered'],
  cancelled: ['annulée', 'cancelled'],
};

/** What a caller is told when the order's status is no longer the one they read: someone else moved it first. */
export const STATUS_MOVED_MEANWHILE = both(
  'L’état de la commande a changé pendant votre action',
  'The order status changed while you were acting on it'
);

/** For the refusals that name a status. A value this table has never heard of is said as it is. */
export function statusWords(status: string): readonly [fr: string, en: string] {
  return STATUS_WORDS[status as OrderStatus] ?? [status, status];
}

export type StatusActor = 'merchant' | 'courier';

/**
 * The happy path, in order. `cancelled` is deliberately absent: it is an exit
 * from the flow rather than a step in it.
 */
export const ORDER_PROGRESSION: OrderStatus[] = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
];

/**
 * Who may move an order *out of* a given status.
 *
 * The merchant's job ends when the bag is packed; the two steps that describe
 * someone physically carrying it belong to whoever is carrying it. `null` means
 * the status is terminal (`delivered`, `cancelled`) or is waiting on something
 * other than a button — `ready` sits there until a courier accepts.
 *
 * Note `ready` and `out_for_delivery` are the courier's, but the *endpoints*
 * that advance them are Phase 5's (`/courier/:orderId/pickup` and `/complete`),
 * because each also writes a pickup time, a proof, or a payout. This table is
 * what those endpoints will check; `PATCH /orders/:id/status` refuses them
 * outright rather than offering a second, evidence-free way to reach
 * `delivered`.
 */
export const STATUS_ACTOR: Record<OrderStatus, StatusActor | null> = {
  pending: 'merchant',
  confirmed: 'merchant',
  preparing: 'merchant',
  ready: 'courier',
  out_for_delivery: 'courier',
  delivered: null,
  cancelled: null,
};

export function progressionIndex(status: OrderStatus): number {
  return ORDER_PROGRESSION.indexOf(status);
}

/** The next step on the happy path, or null at the end of it. */
export function nextStatus(status: OrderStatus): OrderStatus | null {
  const index = progressionIndex(status);
  if (index === -1 || index === ORDER_PROGRESSION.length - 1) return null;
  return ORDER_PROGRESSION[index + 1];
}

/** Still in the shop's queue — i.e. not finished and not cancelled. */
export function isActiveStatus(status: OrderStatus): boolean {
  return status !== 'delivered' && status !== 'cancelled';
}

/**
 * Everyone who can end an order early. Wider than `StatusActor`, which is only
 * the two roles that *advance* one: a shopper and the back office never move an
 * order forward, and `system` is the timer that gives up on finding a courier.
 */
export type CancelActor = 'customer' | 'merchant' | 'admin' | 'system';

/**
 * Who may cancel, and until when. Each rule follows who is out of pocket if the
 * order stops there:
 *
 * - the **shopper**, only while the shop has not answered — once it is
 *   confirmed someone has started cooking for them, and changing their mind is
 *   a conversation, not a button;
 * - the **shop**, while it still holds the bag;
 * - the **back office**, at any point before delivery — it is who gets called
 *   when the other two cannot fix it, courier on the road included;
 * - the **system**, at the two points where an order waits on someone who may
 *   never come: `pending` (the shop has not answered) and `ready` (no courier
 *   has taken it). Which of the two a given timer may act on is
 *   `SYSTEM_CANCEL_FROM`.
 *
 * A delivered order is never cancelled: what happened cannot be undone, and
 * money going back from there is a refund (`RefundsService`).
 *
 * This says who may *ask*. `order_cancel` re-checks the status in the write, so
 * two of them asking in the same second cannot both win.
 */
export function canCancelAs(status: OrderStatus, actor: CancelActor): boolean {
  switch (actor) {
    case 'customer':
      return status === 'pending';
    case 'merchant':
      return status === 'pending' || status === 'confirmed' || status === 'preparing';
    case 'admin':
      return isActiveStatus(status);
    case 'system':
      return status === 'pending' || status === 'ready';
  }
}

/** Why the system gives up on an order. Stored as the order's `cancel_reason`. */
export type SystemCancelReason = 'shop_no_response' | 'no_courier';

/**
 * The one status each timer may cancel from. The shop-answer timer has no
 * business cancelling a packed order, nor the courier timer one the shop has
 * not seen — and an order that moved on since the sweep read it is left alone.
 */
export const SYSTEM_CANCEL_FROM: Record<SystemCancelReason, OrderStatus> = {
  shop_no_response: 'pending',
  no_courier: 'ready',
};

/** The merchant's rule, as `assertTransition` asks it. A courier never cancels: they hand the run back. */
export function canCancel(status: OrderStatus, actor: StatusActor): boolean {
  return actor === 'merchant' && canCancelAs(status, 'merchant');
}

/**
 * Assert a status change is one this actor may make from where the order
 * actually is. Throws rather than returning a boolean so that every caller
 * fails the same way, with the same message.
 *
 * Three separate refusals, because they are three different mistakes:
 * a step that is not the next one, a step that belongs to somebody else, and a
 * step out of a status nobody can leave.
 */
export function assertTransition(from: OrderStatus, to: OrderStatus, actor: StatusActor): void {
  const [frFrom, enFrom] = statusWords(from);
  if (from === to) {
    throw new ForbiddenException(both(`La commande est déjà « ${frFrom} »`, `Order is already "${enFrom}"`));
  }

  if (to === 'cancelled') {
    if (!canCancel(from, actor)) {
      throw new ForbiddenException(
        both(`Une commande « ${frFrom} » ne peut plus être annulée ici`, `An order that is "${enFrom}" can no longer be cancelled here`)
      );
    }
    return;
  }

  if (!isActiveStatus(from)) {
    throw new ForbiddenException(
      both(`La commande est « ${frFrom} » et ne peut plus changer d’état`, `Order is "${enFrom}" and cannot change status`)
    );
  }

  const owner = STATUS_ACTOR[from];
  if (owner === null) {
    throw new ForbiddenException(
      both(`Rien ne peut faire avancer une commande « ${frFrom} »`, `Nothing can move an order out of "${enFrom}"`)
    );
  }
  if (owner !== actor) {
    throw new ForbiddenException(
      both(
        `Seul ${owner === 'merchant' ? 'le commerce' : 'le livreur'} peut faire avancer une commande « ${frFrom} »`,
        `Only the ${owner} can move an order out of "${enFrom}"`
      )
    );
  }

  const expected = nextStatus(from);
  if (to !== expected) {
    // Skipping ahead is refused, not just going backwards: an order that jumps
    // `confirmed` -> `ready` never passed through a kitchen, and its status
    // history — which the dispute flow reads — would say so.
    const [frTo, enTo] = statusWords(to);
    const [frExpected, enExpected] = expected ? statusWords(expected) : ['—', '—'];
    throw new ForbiddenException(
      both(
        `Une commande « ${frFrom} » ne peut passer qu’à « ${frExpected} », pas à « ${frTo} »`,
        `An order that is "${enFrom}" can only move to "${enExpected}", not "${enTo}"`
      )
    );
  }
}
