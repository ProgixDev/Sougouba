import { Inject, Injectable, Logger } from '@nestjs/common';

import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { unwrap } from '../db/unwrap.js';
import type { OrderStatus } from '../orders/order-status.js';
import {
  applicationCopy,
  chatCopy,
  courierCopy,
  customerCopy,
  merchantCopy,
  orderReference,
  type Locale,
} from './messages.js';
import { PushService, type PushContent, type PushMessage } from './push.service.js';

interface OrderContext {
  id: string;
  customerId: string;
  totalCad: number;
  vendor: { name: string; ownerId: string } | null;
  items: { qty: number }[];
}

/**
 * The events the platform pushes about, named the way the business names them.
 *
 * Callers say *what happened* (`orderStatusChanged`, `offerMade`); this decides
 * who hears about it, under which switch, and with what words. Every method
 * looks up what it needs from the order id alone, so a caller never has to
 * thread a vendor name through just to make a notification possible.
 *
 * Like `PushService`, nothing here throws. Callers run these **alongside** the
 * response they are building (`Promise.all`) rather than after it: on a
 * serverless host a promise left running once the response is sent may simply
 * never finish, and awaiting in sequence would add the push's round trips to a
 * merchant's tap.
 */
@Injectable()
export class NotifyService {
  private readonly logger = new Logger(NotifyService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly push: PushService,
  ) {}

  /**
   * The shopper hears about every step their order takes — the cahier des
   * charges asks for « notifications à chaque étape de la livraison ».
   *
   * `preparing` and `ready` used to be left out as the shop's internal steps.
   * They are what the shopper is waiting on between paying and the courier
   * leaving, so they are sent, under the same switch as the other order
   * updates: someone who finds five pushes too many turns that one off.
   * `pending` has none — the shopper has just placed the order themselves.
   */
  async orderStatusChanged(
    orderId: string,
    status: OrderStatus,
  ): Promise<void> {
    const copy = {
      confirmed: { make: customerCopy.confirmed, category: 'orderUpdates' },
      preparing: { make: customerCopy.preparing, category: 'orderUpdates' },
      ready: { make: customerCopy.ready, category: 'orderUpdates' },
      out_for_delivery: {
        make: customerCopy.outForDelivery,
        category: 'deliveryAlerts',
      },
      delivered: { make: customerCopy.delivered, category: 'orderUpdates' },
      cancelled: { make: customerCopy.cancelled, category: 'orderUpdates' },
    } as const;
    if (!(status in copy)) return;
    const { make, category } = copy[status as keyof typeof copy];

    await this.guard('orderStatusChanged', async () => {
      const order = await this.order(orderId);
      if (!order) return;
      const params = {
        ref: orderReference(order.id),
        vendor: order.vendor?.name ?? 'Sougouba',
      };
      await this.push.send([order.customerId], {
        content: (l) => make(params, l),
        url: customerOrderUrl(order.id),
        channel: 'orders',
        category,
      });
    });
  }

  /**
   * An order was cancelled. Everyone still involved hears about it — except
   * whoever did it, who is looking at the result already.
   *
   * `courierId` is the courier the cancellation released, when there was one:
   * by the time this runs their delivery row is gone, so the caller is the only
   * one who still knows who that was.
   */
  async orderCancelled(
    orderId: string,
    event: {
      by: 'customer' | 'merchant' | 'admin' | 'system';
      /** The order's `cancel_reason` — what tells the system's two timers apart. */
      reason?: string | null;
      refunded: boolean;
      courierId?: string | null;
      /** The courier had left with the order and the shop keeps its sale (migration 0087). */
      saleKept?: boolean;
      /** A courier who broke down and still has the goods, the order waiting for another (migration 0088). */
      holderId?: string | null;
    },
  ): Promise<void> {
    await this.guard('orderCancelled', async () => {
      const order = await this.order(orderId);
      if (!order) return;
      const ref = orderReference(order.id);
      const vendor = order.vendor?.name ?? 'Sougouba';
      const sends: Promise<unknown>[] = [];

      if (event.by !== 'customer') {
        const by = event.by;
        sends.push(
          this.push.send([order.customerId], {
            content: (l) => customerCopy.cancelledBy({ ref, vendor, by, reason: event.reason, refunded: event.refunded }, l),
            url: customerOrderUrl(order.id),
            channel: 'orders',
            category: 'orderUpdates',
          }),
        );
      }
      if (event.by !== 'merchant' && order.vendor) {
        const by = event.by;
        sends.push(
          this.push.send([order.vendor.ownerId], {
            content: (l) => merchantCopy.orderCancelled({ ref, by, reason: event.reason, saleKept: event.saleKept }, l),
            url: `/(business)/order/${order.id}`,
            channel: 'orders',
          }),
        );
      }
      if (event.courierId) {
        const courier = await unwrap<{ userId: string } | null>(
          this.db.from('couriers').select('userId:user_id').eq('id', event.courierId).maybeSingle(),
        );
        if (courier) {
          sends.push(
            this.push.send([courier.userId], {
              content: (l) => courierCopy.runCancelled({ ref, vendor }, l),
              url: '/(courier)/(tabs)/missions',
              channel: 'orders',
            }),
          );
        }
      }
      if (event.holderId) {
        const holder = await unwrap<{ userId: string } | null>(
          this.db.from('couriers').select('userId:user_id').eq('id', event.holderId).maybeSingle(),
        );
        if (holder) {
          sends.push(
            this.push.send([holder.userId], {
              content: (l) => courierCopy.heldOrderCancelled({ ref }, l),
              url: '/(courier)/(tabs)/missions',
              channel: 'orders',
            }),
          );
        }
      }
      await Promise.all(sends);
    });
  }

  /**
   * The shop has not answered an order yet: one reminder, before the order is
   * cancelled for lack of an answer. `minutesLeft` is how long it still has.
   */
  async orderWaitingForShop(orderId: string, minutesLeft: number | null): Promise<void> {
    await this.guard('orderWaitingForShop', async () => {
      const order = await this.order(orderId);
      if (!order?.vendor) return;
      const ref = orderReference(order.id);
      await this.push.send([order.vendor.ownerId], {
        content: (l) => merchantCopy.orderWaiting({ ref, minutesLeft }, l),
        url: `/(business)/order/${order.id}`,
        channel: 'orders',
      });
    });
  }

  /**
   * A courier accepted a run and has not come for it. `late` is the one
   * reminder, with how long they still have; `taken_back` tells them the run
   * is no longer theirs. The courier is named by the caller: by the time the
   * second one is sent, the order no longer says who was carrying it.
   */
  async courierPickupOverdue(
    orderId: string,
    courierId: string,
    event: { kind: 'late'; minutesLeft: number | null } | { kind: 'taken_back' },
  ): Promise<void> {
    await this.guard('courierPickupOverdue', async () => {
      const [order, courier] = await Promise.all([
        this.order(orderId),
        unwrap<{ userId: string } | null>(this.db.from('couriers').select('userId:user_id').eq('id', courierId).maybeSingle()),
      ]);
      if (!order || !courier) return;
      const params = { ref: orderReference(order.id), vendor: order.vendor?.name ?? 'Sougouba' };
      await this.push.send([courier.userId], {
        content: (l) =>
          event.kind === 'late'
            ? courierCopy.pickupOverdue({ ...params, minutesLeft: event.minutesLeft }, l)
            : courierCopy.runTakenBack(params, l),
        // The run while it is still theirs; the missions list once it is not.
        url: event.kind === 'late' ? `/(courier)/delivery/${order.id}` : '/(courier)/(tabs)/missions',
        channel: 'orders',
      });
    });
  }

  /**
   * A delivery in progress is past its estimated arrival at the customer
   * (migration 0086): the courier is reminded, once, and pointed at the run —
   * where a problem is reported and a customer who is not there is handled.
   */
  async courierDeliveryLate(orderId: string, courierId: string, lateMin: number): Promise<void> {
    await this.guard('courierDeliveryLate', async () => {
      const courier = await unwrap<{ userId: string } | null>(
        this.db.from('couriers').select('userId:user_id').eq('id', courierId).maybeSingle(),
      );
      if (!courier) return;
      await this.push.send([courier.userId], {
        content: (l) => courierCopy.deliveryLate({ ref: orderReference(orderId), lateMin }, l),
        url: `/(courier)/delivery/${orderId}`,
        channel: 'orders',
      });
    });
  }

  /**
   * The back office sent another courier for an order whose courier cannot go
   * on (migration 0088). The customer is told why their courier changes — sent
   * whatever switches they turned off: it is their order that is waiting — and
   * the courier holding the order is told to keep it and stay put.
   */
  async handoverDecided(orderId: string, fromCourierId: string): Promise<void> {
    await this.guard('handoverDecided', async () => {
      const [order, courier] = await Promise.all([
        this.order(orderId),
        unwrap<{ userId: string } | null>(this.db.from('couriers').select('userId:user_id').eq('id', fromCourierId).maybeSingle()),
      ]);
      const ref = orderReference(orderId);
      const sends: Promise<unknown>[] = [];
      if (order) {
        sends.push(
          this.push.send([order.customerId], {
            content: (l) => customerCopy.courierChanging({ ref, vendor: order.vendor?.name ?? 'Sougouba' }, l),
            url: customerOrderUrl(order.id),
            channel: 'orders',
          }),
        );
      }
      if (courier) {
        sends.push(
          this.push.send([courier.userId], {
            content: (l) => courierCopy.handoverDecided({ ref }, l),
            url: '/(courier)/(tabs)/missions',
            channel: 'orders',
          }),
        );
      }
      await Promise.all(sends);
    });
  }

  /** A courier accepted a hand-over: the one still holding the order is told who is coming for it. */
  async handoverTaken(orderId: string, fromCourierId: string, takerName: string): Promise<void> {
    await this.guard('handoverTaken', async () => {
      const courier = await unwrap<{ userId: string } | null>(
        this.db.from('couriers').select('userId:user_id').eq('id', fromCourierId).maybeSingle(),
      );
      if (!courier) return;
      await this.push.send([courier.userId], {
        content: (l) => courierCopy.handoverTaken({ ref: orderReference(orderId), name: takerName }, l),
        url: '/(courier)/(tabs)/missions',
        channel: 'orders',
      });
    });
  }

  /** The customer said the order has not arrived (migration 0087): the courier carrying it is told, once. */
  async courierCustomerWaiting(orderId: string, courierId: string): Promise<void> {
    await this.guard('courierCustomerWaiting', async () => {
      const courier = await unwrap<{ userId: string } | null>(
        this.db.from('couriers').select('userId:user_id').eq('id', courierId).maybeSingle(),
      );
      if (!courier) return;
      await this.push.send([courier.userId], {
        content: (l) => courierCopy.customerWaiting({ ref: orderReference(orderId) }, l),
        url: `/(courier)/delivery/${orderId}`,
        channel: 'orders',
      });
    });
  }

  /** A paid order has just landed in the shop's queue. */
  async orderPlaced(orderId: string): Promise<void> {
    await this.guard('orderPlaced', async () => {
      const order = await this.order(orderId);
      if (!order?.vendor) return;
      const params = {
        ref: orderReference(order.id),
        items: order.items.reduce((sum, line) => sum + line.qty, 0),
        totalCad: order.totalCad,
      };
      await this.push.send([order.vendor.ownerId], {
        content: (l) => merchantCopy.newOrder(params, l),
        url: `/(business)/order/${order.id}`,
        channel: 'orders',
      });
    });
  }

  /**
   * The monthly subscription could not be charged. Stripe emails the merchant
   * too, and retries on its own; this is the nudge that reaches a phone.
   *
   * `offlineAt` is when the shop goes offline unless the payment is settled —
   * null while the subscription is not required to sell.
   */
  async subscriptionPaymentFailed(vendorId: string, offlineAt: string | null = null): Promise<void> {
    await this.guard('subscriptionPaymentFailed', async () => {
      await this.toShopOwner(vendorId, (l) => merchantCopy.subscriptionPaymentFailed({ offlineAt }, l));
    });
  }

  /** The shop left the catalogue because its subscription is not in order. */
  async shopTakenOffline(
    vendorId: string,
    cause: 'never_subscribed' | 'past_due' | 'canceled' | 'no_payout_account',
    // The shop had a free period and it ran out: it is told that, not asked to "subscribe" as if it were new.
    afterFreePeriod = false,
  ): Promise<void> {
    await this.guard('shopTakenOffline', async () => {
      await this.toShopOwner(vendorId, (l) => merchantCopy.shopTakenOffline({ cause, afterFreePeriod }, l));
    });
  }

  /** The subscription has just become required: the shop is told it sells for free until `freeUntil`. */
  async subscriptionNowRequired(vendorId: string, freeUntil: string, offlineOn: string): Promise<void> {
    await this.guard('subscriptionNowRequired', async () => {
      await this.toShopOwner(vendorId, (l) => merchantCopy.subscriptionNowRequired({ freeUntil, offlineOn }, l));
    });
  }

  /** The shop's free period is about to end: subscribe to stay online. Sent twice, see `SubscriptionEnforcementService`. */
  async freePeriodEnding(vendorId: string, freeUntil: string, offlineOn: string): Promise<void> {
    await this.guard('freePeriodEnding', async () => {
      await this.toShopOwner(vendorId, (l) => merchantCopy.freePeriodEnding({ freeUntil, offlineOn }, l));
    });
  }

  /** The subscription is in order again: the shop is back in the catalogue. */
  async shopBackOnline(vendorId: string): Promise<void> {
    await this.guard('shopBackOnline', async () => {
      await this.toShopOwner(vendorId, (l) => merchantCopy.shopBackOnline({}, l));
    });
  }

  /** A message about the shop's subscription, to its owner, opening the screen where it is managed. */
  private async toShopOwner(vendorId: string, content: (locale: Locale) => PushContent): Promise<void> {
    const vendor = await unwrap<{ ownerId: string } | null>(
      this.db.from('vendors').select('ownerId:owner_id').eq('id', vendorId).maybeSingle(),
    );
    if (!vendor) return;
    await this.push.send([vendor.ownerId], { content, url: '/(business)/(tabs)/profile', channel: 'orders' });
  }

  /** The shopper opened a dispute: the merchant is asked to answer it. */
  async disputeOpened(orderId: string): Promise<void> {
    await this.guard('disputeOpened', async () => {
      const order = await this.order(orderId);
      if (!order?.vendor) return;
      const ref = orderReference(order.id);
      await this.push.send([order.vendor.ownerId], {
        content: (l) => merchantCopy.disputeOpened({ ref }, l),
        url: `/(business)/order/${order.id}`,
        channel: 'orders',
      });
    });
  }

  /** The back office wrote to the shop on the problem it reported on this order: it is the shop's turn to answer. */
  async shopIssueReplied(orderId: string): Promise<void> {
    await this.guard('shopIssueReplied', async () => {
      const order = await this.order(orderId);
      if (!order?.vendor) return;
      const ref = orderReference(order.id);
      await this.push.send([order.vendor.ownerId], {
        content: (l) => merchantCopy.shopIssueReplied({ ref }, l),
        url: `/(business)/order/${order.id}`,
        channel: 'orders',
      });
    });
  }

  /** The back office closed the problem the shop reported on this order: the shop was waiting for an answer. */
  async shopIssueResolved(orderId: string): Promise<void> {
    await this.guard('shopIssueResolved', async () => {
      const order = await this.order(orderId);
      if (!order?.vendor) return;
      const ref = orderReference(order.id);
      await this.push.send([order.vendor.ownerId], {
        content: (l) => merchantCopy.shopIssueResolved({ ref }, l),
        url: `/(business)/order/${order.id}`,
        channel: 'orders',
      });
    });
  }

  /**
   * The back office settled the shopper's dispute. Both sides are told: the
   * shopper asked, and the shop is the one the decision is about.
   */
  async disputeResolved(orderId: string): Promise<void> {
    await this.guard('disputeResolved', async () => {
      const order = await this.order(orderId);
      if (!order) return;
      const ref = orderReference(order.id);
      await Promise.all([
        this.push.send([order.customerId], {
          content: (l) => customerCopy.disputeResolved({ ref }, l),
          url: customerOrderUrl(order.id),
          channel: 'orders',
          category: 'orderUpdates',
        }),
        order.vendor
          ? this.push.send([order.vendor.ownerId], {
              content: (l) => merchantCopy.disputeDecided({ ref }, l),
              url: `/(business)/order/${order.id}`,
              channel: 'orders',
            })
          : Promise.resolve(),
      ]);
    });
  }

  /** One side wrote in a dispute's thread: the other side is told. */
  async disputeMessage(orderId: string, from: 'customer' | 'merchant'): Promise<void> {
    await this.guard('disputeMessage', async () => {
      const order = await this.order(orderId);
      if (!order) return;
      const ref = orderReference(order.id);
      if (from === 'merchant') {
        await this.push.send([order.customerId], {
          content: (l) => customerCopy.disputeShopReplied({ ref }, l),
          url: customerOrderUrl(order.id),
          channel: 'orders',
          category: 'orderUpdates',
        });
      } else if (order.vendor) {
        await this.push.send([order.vendor.ownerId], {
          content: (l) => merchantCopy.disputeCustomerWrote({ ref }, l),
          url: `/(business)/order/${order.id}`,
          channel: 'orders',
        });
      }
    });
  }

  /** The platform asked one side of a dispute a question: that side is told, and only that side. */
  async disputeQuestion(orderId: string, to: 'customer' | 'merchant'): Promise<void> {
    await this.guard('disputeQuestion', async () => {
      const order = await this.order(orderId);
      if (!order) return;
      const ref = orderReference(order.id);
      if (to === 'customer') {
        await this.push.send([order.customerId], {
          content: (l) => customerCopy.disputeQuestion({ ref }, l),
          url: customerOrderUrl(order.id),
          channel: 'orders',
          category: 'orderUpdates',
        });
      } else if (order.vendor) {
        await this.push.send([order.vendor.ownerId], {
          content: (l) => merchantCopy.disputeQuestion({ ref }, l),
          url: `/(business)/order/${order.id}`,
          channel: 'orders',
        });
      }
    });
  }

  /**
   * A team member answered the customer's escalated support conversation.
   * No category: it is the answer to something they asked for, not a
   * notification type they could have switched off.
   */
  async supportReplied(customerId: string): Promise<void> {
    await this.guard('supportReplied', async () => {
      await this.push.send([customerId], {
        content: (l) => customerCopy.supportReplied({}, l),
        url: '/(customer)/account/support',
        channel: 'orders',
      });
    });
  }

  /**
   * A chat message about an order, for the other side. No category for the
   * shopper: it is someone at their door asking something, not a notification
   * type to switch off. The courier's taps open the run's chat, the shopper's
   * open theirs.
   */
  async orderMessage(message: {
    orderId: string;
    to: 'customer' | 'courier';
    recipient: string;
    senderName: string;
    body: string;
  }): Promise<void> {
    await this.guard('orderMessage', async () => {
      const params = { name: message.senderName, text: message.body };
      await this.push.send([message.recipient], {
        content: (l) => chatCopy.newMessage(params, l),
        url: message.to === 'customer' ? `/(customer)/chat/${message.orderId}` : `/(courier)/chat/${message.orderId}`,
        channel: 'orders',
      });
    });
  }

  /**
   * The back office approved a shop or a courier. A file sent back or refused
   * is announced too (`applicationNeedsChanges`, `applicationRefused`), without
   * its reason; a suspension is not — that one is said by a person.
   */
  async applicationApproved(
    kind: 'vendor' | 'courier',
    id: string,
    // A shop approved while the subscription is required is not live yet: it
    // is told what puts it online rather than that it is. One approved onto a
    // free period is live, and is told until when.
    // `awaitingPayouts`: approved, and offline until it has somewhere for its money to go.
    opts: { awaitingSubscription?: boolean; awaitingPayouts?: boolean; freeUntil?: string | null } = {},
  ): Promise<void> {
    await this.guard('applicationApproved', async () => {
      if (kind === 'vendor') {
        const vendor = await unwrap<{ name: string; ownerId: string } | null>(
          this.db
            .from('vendors')
            .select('name, ownerId:owner_id')
            .eq('id', id)
            .maybeSingle(),
        );
        if (!vendor) return;
        const awaitingSubscription = opts.awaitingSubscription === true;
        const awaitingPayouts = opts.awaitingPayouts === true;
        await this.push.send([vendor.ownerId], {
          content: (l) =>
            applicationCopy.vendorApproved(
              { name: vendor.name, awaitingSubscription, awaitingPayouts, freeUntil: opts.freeUntil ?? null },
              l,
            ),
          // The dashboard for a shop that has payouts to set up: its first-steps card is there.
          url: awaitingSubscription && !awaitingPayouts ? '/(business)/(tabs)/profile' : '/(business)/(tabs)/dashboard',
          channel: 'orders',
        });
        return;
      }
      const courier = await unwrap<{ userId: string } | null>(
        this.db
          .from('couriers')
          .select('userId:user_id')
          .eq('id', id)
          .maybeSingle(),
      );
      if (!courier) return;
      await this.push.send([courier.userId], {
        content: (l) => applicationCopy.courierApproved({}, l),
        url: '/(courier)/(tabs)/missions',
        channel: 'orders',
      });
    });
  }

  /**
   * An administrator sent the file back with something to fix. The message
   * says only that — what was asked is read in the app, on the screen the
   * notification opens, where the file can be corrected and sent again.
   */
  async applicationNeedsChanges(kind: 'vendor' | 'courier', id: string): Promise<void> {
    await this.toApplicant('applicationNeedsChanges', kind, id, (l) => applicationCopy.needsChanges({}, l));
  }

  /**
   * The file was refused. It used to say nothing at all, on the grounds that a
   * refusal deserves a reason a lock screen cannot carry — which left the
   * applicant waiting on a decision already taken. The reason still does not
   * travel: the message says the file was read, and the app shows the rest.
   */
  async applicationRefused(kind: 'vendor' | 'courier', id: string): Promise<void> {
    await this.toApplicant('applicationRefused', kind, id, (l) => applicationCopy.refused({}, l));
  }

  /** The shop's owner or the courier, on the screen that states where their file stands. */
  private async toApplicant(
    what: string,
    kind: 'vendor' | 'courier',
    id: string,
    content: PushMessage['content'],
  ): Promise<void> {
    await this.guard(what, async () => {
      const row =
        kind === 'vendor'
          ? await unwrap<{ userId: string } | null>(
              this.db.from('vendors').select('userId:owner_id').eq('id', id).maybeSingle(),
            )
          : await unwrap<{ userId: string } | null>(
              this.db.from('couriers').select('userId:user_id').eq('id', id).maybeSingle(),
            );
      if (!row) return;
      await this.push.send([row.userId], {
        content,
        url: kind === 'vendor' ? '/(business)/(tabs)/dashboard' : '/(courier)/(tabs)/missions',
        channel: 'orders',
      });
    });
  }

  /**
   * The courier is at the door and cannot reach the shopper (migration 0085):
   * they are told the courier is waiting, and for how long, before the order
   * is left there.
   *
   * **No category**: sent whatever the shopper's switches say. Every other
   * push to a shopper is news they may not want; this one is the only chance
   * they get to come to the door before their order is left outside it. A
   * switch turned off months ago for « alertes de livraison » was not a
   * decision about that.
   */
  async courierWaitingAtDoor(orderId: string, minutes: number): Promise<void> {
    await this.guard('courierWaitingAtDoor', async () => {
      const order = await this.order(orderId);
      if (!order) return;
      await this.push.send([order.customerId], {
        content: (l) => customerCopy.courierWaiting({ ref: orderReference(order.id), minutes }, l),
        url: customerOrderUrl(order.id),
        channel: 'orders',
      });
    });
  }

  /**
   * Nobody came during the wait: the order is delivered, at the door. Said in
   * place of the usual « livrée », and for the same reason as the notice
   * before it, whatever the switches say: an order outside a door is not an
   * update, it is where someone's groceries are.
   */
  async orderLeftAtDoor(orderId: string): Promise<void> {
    await this.guard('orderLeftAtDoor', async () => {
      const order = await this.order(orderId);
      if (!order) return;
      await this.push.send([order.customerId], {
        content: (l) => customerCopy.leftAtDoor({ ref: orderReference(order.id) }, l),
        url: customerOrderUrl(order.id),
        channel: 'orders',
      });
    });
  }

  /** The back office wrote to the courier on the incident they reported: it is the courier's turn to answer. */
  async courierIssueReplied(orderId: string): Promise<void> {
    await this.toCourierOfOrder('courierIssueReplied', orderId, (ref) => (l) => courierCopy.issueReplied({ ref }, l));
  }

  /** The back office closed the incident the courier reported. */
  async courierIssueResolved(orderId: string): Promise<void> {
    await this.toCourierOfOrder('courierIssueResolved', orderId, (ref) => (l) => courierCopy.issueResolved({ ref }, l));
  }

  /**
   * The courier carrying an order, about that order. Opens the run — a screen
   * every build of the app has; the incident and its conversation are one tap
   * from it.
   */
  private async toCourierOfOrder(what: string, orderId: string, content: (ref: string) => PushMessage['content']): Promise<void> {
    await this.guard(what, async () => {
      const delivery = await unwrap<{ courier: { userId: string } | { userId: string }[] | null } | null>(
        this.db.from('order_deliveries').select('courier:couriers(userId:user_id)').eq('order_id', orderId).maybeSingle(),
      );
      const courier = Array.isArray(delivery?.courier) ? delivery?.courier[0] : delivery?.courier;
      if (!courier) return;
      await this.push.send([courier.userId], {
        content: content(orderReference(orderId)),
        url: `/(courier)/delivery/${orderId}`,
        channel: 'orders',
      });
    });
  }

  /** The back office approved or refused the change a courier asked to their file (migration 0084). */
  async courierChangeDecided(courierId: string, approved: boolean): Promise<void> {
    await this.toCourierProfile('courierChangeDecided', courierId, (l) => courierCopy.changeDecided({ approved }, l));
  }

  /** A courier's insurance runs out in `days` days. */
  async courierInsuranceExpiring(courierId: string, days: number): Promise<void> {
    await this.toCourierProfile('courierInsuranceExpiring', courierId, (l) => courierCopy.insuranceExpiring({ days }, l));
  }

  /** A courier's insurance has run out: they are off shift until a new one is approved. */
  async courierInsuranceExpired(courierId: string): Promise<void> {
    await this.toCourierProfile('courierInsuranceExpired', courierId, (l) => courierCopy.insuranceExpired({}, l));
  }

  /**
   * A courier, about their own file. Opens their profile — a screen every
   * build of the app has — where the file and what is asked of it are one tap
   * away.
   */
  private async toCourierProfile(what: string, courierId: string, content: PushMessage['content']): Promise<void> {
    await this.guard(what, async () => {
      const courier = await unwrap<{ userId: string } | null>(
        this.db.from('couriers').select('userId:user_id').eq('id', courierId).maybeSingle(),
      );
      if (!courier) return;
      await this.push.send([courier.userId], { content, url: '/(courier)/(tabs)/profile', channel: 'orders' });
    });
  }

  /**
   * A courier was offered a run. The offer lapses in seconds, so this is the
   * one push sent at the highest urgency the channel allows (see the app's
   * `offers` channel).
   */
  async offerMade(offer: {
    courierId: string;
    vendorId: string;
    distanceToPickupKm: number;
    earningsCad: number;
  }) {
    await this.guard('offerMade', async () => {
      const [courier, vendor] = await Promise.all([
        unwrap<{ userId: string } | null>(
          this.db
            .from('couriers')
            .select('userId:user_id')
            .eq('id', offer.courierId)
            .maybeSingle(),
        ),
        unwrap<{ name: string } | null>(
          this.db
            .from('vendors')
            .select('name')
            .eq('id', offer.vendorId)
            .maybeSingle(),
        ),
      ]);
      if (!courier) return;
      const params = {
        vendor: vendor?.name ?? 'Sougouba',
        km: offer.distanceToPickupKm,
        earningsCad: offer.earningsCad,
      };
      await this.push.send([courier.userId], {
        content: (l) => courierCopy.newOffer(params, l),
        url: '/(courier)/(tabs)/missions',
        channel: 'offers',
      });
    });
  }

  // ──────────────────────────────────────────────────────────────────────────

  private async order(orderId: string): Promise<OrderContext | null> {
    const row = await unwrap<{
      id: string;
      customerId: string;
      totalCad: string | number;
      vendor: { name: string; ownerId: string } | null;
      items: { qty: number }[];
    } | null>(
      this.db
        .from('orders')
        .select(
          'id, customerId:customer_id, totalCad:total_cad, vendor:vendors(name, ownerId:owner_id), items:order_items(qty)',
        )
        .eq('id', orderId)
        .maybeSingle(),
    );
    return row ? { ...row, totalCad: Number(row.totalCad) } : null;
  }

  /** A notification is never worth failing the caller over. */
  private async guard(event: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn(`Push for ${event} skipped: ${String(error)}`);
    }
  }
}

function customerOrderUrl(orderId: string): string {
  return `/(customer)/order/${orderId}`;
}
