import { ConflictException, Inject, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import type { PostgrestError } from '@supabase/supabase-js';

import type { Page } from '../catalog/dto/query.dto.js';
import { containsPattern, escapeLikePattern } from '../common/sql/like.js';
import type { Db } from '../db/client.js';
import { camelize } from '../db/case.js';
import { DB } from '../db/db.module.js';
import { one } from '../db/embed.js';
import { unwrap, unwrapRpc } from '../db/unwrap.js';
import {
  num,
  numOrNull,
  type AdminOrderDetail,
  type AdminOrderListItem,
  type AdminOverviewStats,
  type AdminSearchResult,
} from './dto/admin-detail.dto.js';
import type {
  AdminSearchQuery,
  AskDisputeInput,
  CourierIssueQuery,
  DisputeQuery,
  OrderListQuery,
  CourierIssueReplyInput,
  ResolveCourierIssueInput,
  ResolveDisputeInput,
  ResolveShopIssueInput,
  ShopIssueMessageInput,
  ShopIssueUploadInput,
  ShopIssueQuery,
} from './dto/admin.dto.js';
import { RefundsService } from './refunds.service.js';
import { roundCad } from '../orders/pricing.js';
import { formatReceiptNumber } from '../orders/receipts/receipt.js';
import { deltaPct, overviewWindow, round2, type OverviewRange } from './stats-window.js';
import { NotifyService } from '../notifications/notify.service.js';
import { completeThread, DISPUTE_CLOSED, DISPUTE_FULL, loadDisputeThreads } from '../orders/dispute-thread.js';
import {
  assertShopIssueAttachments,
  createShopIssueUpload,
  loadShopIssueThreads,
  postShopIssueMessage,
  shopIssueThread,
  type ShopIssueEnds,
} from '../orders/shop-issue-thread.js';
import {
  courierIssueThread,
  loadCourierIssueThreads,
  postCourierIssueMessage,
  readAbsentWait,
  type CourierIssueEnds,
} from '../courier/courier-issue-thread.js';
import { PayoutRetryService } from '../billing/payout-retry.service.js';
import { both } from '../common/i18n/bilingual.js';

/**
 * True for a query made only of hex digits and dashes — someone pasting back a
 * fragment of an order id rather than typing a name.
 *
 * Exported so a test can pin the branch: it decides between an indexable
 * prefix match on the uuid and a name search, and getting it wrong turns a
 * typeahead into a sequential scan of the orders table.
 */
export function looksLikeIdFragment(value: string): boolean {
  return /^[0-9a-fA-F-]{2,}$/.test(value);
}

/**
 * The back office's arbitration surface — CDC addendum §04's "gestion des
 * litiges".
 *
 * This is where the mock ran out of model rather than out of screens.
 * `OrderDispute.status` is a `'open' | 'answered'` union: there was no value
 * for *settled*, because nothing in the app was entitled to settle one. And
 * `CourierIssue` has no status at all — a courier could report that nobody
 * answered the door and the report would sit there forever, unread and
 * unclosable. Both enums gained their missing values in the first migration;
 * these are the endpoints that use them.
 */
export type InsightsArea =
  | 'vendors'
  | 'couriers'
  | 'orders'
  | 'users'
  | 'disputes'
  | 'courier_issues'
  | 'support'
  | 'moderation';

@Injectable()
export class AdminService {
  // No `AuditService` here any more: every audited action writes its own log
  // entry inside the transaction that makes the change. Only the *read* side
  // of the log is still a service, and only the controller needs it.
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly refunds: RefundsService,
    private readonly notify: NotifyService,
    private readonly payoutRetry?: PayoutRetryService
  ) {}

  // ── disputes ──────────────────────────────────────────────────────────────

  async listDisputes(query: DisputeQuery): Promise<Page<unknown>> {
    // The two inner joins become one embed. `!inner` matters: without it
    // PostgREST left-joins, and a dispute whose order or shop had vanished
    // would come back with nulls where the queue expects a shop name.
    let q = this.db
      .from('disputes')
      .select(
        // `*` rather than a list: `resolution`, `waiting_on` and the decision's
        // refund arrive with migration 0070, and a queue that named them would
        // not open on a database it has not reached.
        `*,
         orders!inner(
           orderTotalCad:total_cad, orderStatus:status, orderCreatedAt:created_at,
           refundedAt:refunded_at, refundAmountCad:refund_amount_cad, customerName:customer_name,
           vendors!inner(vendorId:id, vendorName:name)
         )`,
        { count: 'exact' }
      );

    if (query.status) q = q.eq('status', query.status);
    // The triage default: everything still waiting on a human. A dispute the
    // merchant has answered is still open business — the platform has not
    // decided anything yet.
    if (query.openOnly) q = q.in('status', ['open', 'answered']);
    // Used by `disputeDetail` so one projection serves both the queue and the
    // detail page — see there.
    if (query.orderId) q = q.eq('order_id', query.orderId);

    const { data, count, error } = await q
      // Oldest first: a queue is worked from the front, and the dispute that
      // has waited longest is the one whose shopper has waited longest.
      .order('opened_at', { ascending: (query.dir ?? 'asc') === 'asc' })
      .order('order_id', { ascending: true })
      .range(query.offset, query.offset + query.limit - 1);
    if (error) throw unexpectedDbError(error);

    return {
      // Flattened back to the shape the join produced, so the dashboard sees
      // no difference between this and what it was already reading.
      items: (data ?? []).map((r: any) => {
        const order = one(r.orders);
        const vendor = one(order?.vendors);
        return {
          orderId: r.order_id,
          reason: r.reason,
          message: r.message,
          status: r.status,
          openedAt: r.opened_at,
          merchantReply: r.merchant_reply,
          answeredAt: r.answered_at,
          resolvedAt: r.resolved_at,
          // The decision: why, and what was given back with it.
          resolution: r.resolution ?? null,
          decisionRefundCad: r.refund_amount_cad == null ? null : Number(r.refund_amount_cad),
          // The side the platform asked a question that is still unanswered.
          waitingOn: r.waiting_on ?? null,
          vendorId: vendor?.vendorId,
          orderTotalCad: Number(order?.orderTotalCad),
          orderStatus: order?.orderStatus,
          orderCreatedAt: order?.orderCreatedAt,
          refundedAt: order?.refundedAt ?? null,
          refundAmountCad: order?.refundAmountCad == null ? null : Number(order.refundAmountCad),
          customerName: order?.customerName ?? null,
          vendorName: vendor?.vendorName,
        };
      }),
      total: count ?? 0,
      limit: query.limit,
      offset: query.offset,
    };
  }

  /**
   * One dispute, keyed by its order: the queue's row, its thread, and what an
   * administrator needs in front of them to decide.
   *
   * The row is the same projection `listDisputes` returns — two shapes for one
   * entity is how they drift. On top of it:
   *
   * - `messages`: the thread, every photo with a signed link;
   * - `context`: what was ordered and what it cost, who carried it and the
   *   proof they left, and the marks the shopper gave the same order. A claim
   *   of « low quality » reads differently beside five stars, and a claim of
   *   « never arrived » beside a photo of the bag at the door.
   */
  async disputeDetail(orderId: string) {
    const page = await this.listDisputes({ limit: 1, offset: 0, orderId });
    const [row] = page.items as Record<string, any>[];
    if (!row) throw new NotFoundException(both('Aucun litige sur cette commande', 'No dispute on this order'));

    const [threads, context] = await Promise.all([
      loadDisputeThreads(this.db, [orderId], this.logger),
      this.disputeContext(orderId),
    ]);
    return {
      ...row,
      messages: completeThread(threads.get(orderId), row as Parameters<typeof completeThread>[1]),
      context,
    };
  }

  /** The order behind a dispute, as far as deciding it goes. Never fails the page: it is context. */
  private async disputeContext(orderId: string) {
    const [order, review] = await Promise.all([
      this.db
        .from('orders')
        .select(
          `subtotalCad:subtotal_cad, deliveryFeeCad:delivery_fee_cad, totalCad:total_cad,
           items:order_items(name, qty, unitPriceCad:unit_price_cad),
           delivery:order_deliveries(pickedUpAt:picked_up_at, deliveredAt:delivered_at,
             courier:couriers(id, fullName:full_name),
             proof:delivery_proofs(method, imagePath:image_path, note, at))`
        )
        .eq('id', orderId)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error) this.logger.warn(`Dispute context for order ${orderId} could not be read: ${error.message}`);
          return data as Record<string, any> | null;
        }),
      // On its own, and tolerant: `order_reviews` is a table an older database may not have.
      this.db
        .from('order_reviews')
        .select('vendorRating:vendor_rating, courierRating:courier_rating, comment, createdAt:created_at')
        .eq('order_id', orderId)
        .maybeSingle()
        .then(({ data, error }) => (error ? null : data)),
    ]);
    if (!order) return null;

    const delivery = one<any>(order.delivery);
    const courier = one<any>(delivery?.courier);
    const proof = one<any>(delivery?.proof);
    let proofUrl: string | null = null;
    if (proof?.imagePath) {
      const signed = await this.db.storage.from(DELIVERY_PROOFS_BUCKET).createSignedUrl(proof.imagePath, 60 * 60);
      if (signed.error) this.logger.warn(`Could not sign the proof of order ${orderId}: ${signed.error.message}`);
      proofUrl = signed.data?.signedUrl ?? null;
    }

    return {
      items: ((order.items ?? []) as any[]).map((i) => ({
        name: i.name,
        qty: i.qty,
        unitPriceCad: Number(i.unitPriceCad),
      })),
      subtotalCad: Number(order.subtotalCad),
      deliveryFeeCad: Number(order.deliveryFeeCad),
      totalCad: Number(order.totalCad),
      courier: courier ? { id: courier.id, fullName: courier.fullName } : null,
      pickedUpAt: delivery?.pickedUpAt ?? null,
      deliveredAt: delivery?.deliveredAt ?? null,
      proof: proof ? { method: proof.method, note: proof.note ?? null, at: proof.at, imageUrl: proofUrl } : null,
      review: review
        ? {
            vendorRating: (review as any).vendorRating,
            courierRating: (review as any).courierRating ?? null,
            comment: (review as any).comment ?? null,
            createdAt: (review as any).createdAt,
          }
        : null,
    };
  }

  /**
   * The platform asks one side of a dispute a question before deciding.
   *
   * It is a message in the thread like any other — both sides read it — but it
   * says whom it is for, the dispute then waits on that side (`waiting_on`),
   * and that side alone is told. Written and audited together, in
   * `dispute_post_message`.
   */
  async askDisputeParty(adminId: string, orderId: string, input: AskDisputeInput) {
    await unwrapRpc<unknown>(
      this.db.rpc('dispute_post_message', {
        p_order_id: orderId,
        p_author: 'admin',
        p_author_id: adminId,
        p_body: input.message,
        p_attachments: [],
        p_addressed_to: input.to,
      }),
      (error) => {
        if (error.code === NOT_FOUND) throw new NotFoundException(both('Aucun litige sur cette commande', 'No dispute on this order'));
        if (error.code === DISPUTE_CLOSED) throw new ConflictException(both('Ce litige est déjà tranché', 'This dispute is already decided'));
        if (error.code === DISPUTE_FULL) throw new ConflictException(both(
          'Ce litige a atteint son nombre maximal de messages',
          'This dispute has reached its message limit'
        ));
        throw unexpectedDbError(error);
      }
    );
    await this.notify.disputeQuestion(orderId, input.to);
    return this.disputeDetail(orderId);
  }

  /**
   * Settle a dispute, optionally with money.
   *
   * The refund goes **first**, outside the status write: if Stripe refuses, the
   * dispute stays open and can be tried again, which is recoverable. A dispute
   * marked resolved-with-refund whose refund never happened is not — the
   * shopper has been told they were paid.
   */
  async resolveDispute(adminId: string, orderId: string, input: ResolveDisputeInput) {
    const dispute = await unwrap<{ orderId: string; status: string } | null>(
      this.db.from('disputes').select('orderId:order_id, status').eq('order_id', orderId).maybeSingle()
    );
    if (!dispute) throw new NotFoundException(both('Aucun litige sur cette commande', 'No dispute on this order'));
    if (dispute.status === 'resolved' || dispute.status === 'rejected') {
      throw new ConflictException(
        both(`Ce litige est déjà ${dispute.status === 'resolved' ? 'résolu' : 'rejeté'}`, `This dispute is already ${dispute.status}`)
      );
    }

    if (input.refundAmountCad !== undefined) {
      await this.refunds.refundOrder(adminId, orderId, {
        amountCad: input.refundAmountCad,
        reason: `Litige ${input.outcome}: ${input.note}`,
      });
    }

    // The status write and its audit entry land in one transaction, inside
    // `admin_resolve_dispute`. `AuditService.record` used to be handed the
    // caller's `tx` for exactly this reason: an audit entry for a change that
    // rolled back is a lie, and a change that committed without its entry is
    // the gap the table exists to close. There is no `tx` to pass over
    // PostgREST, so the pair moved into SQL together.
    await unwrapRpc<unknown>(
      this.db.rpc('admin_resolve_dispute', {
        p_admin_id: adminId,
        p_order_id: orderId,
        p_outcome: input.outcome,
        p_note: input.note,
        // Kept on the dispute beside the decision, so both sides read what was
        // given back without going to look at the order.
        ...(input.refundAmountCad !== undefined ? { p_refund_amount_cad: input.refundAmountCad } : {}),
        p_changes: {
          status: { from: dispute.status, to: input.outcome },
          // Recorded here as well as under `order.refund` above: the two are
          // separate decisions and a dispute read on its own should not have
          // to go looking for whether money moved.
          ...(input.refundAmountCad !== undefined
            ? { refundAmountCad: { from: null, to: input.refundAmountCad } }
            : {}),
        },
      }),
      (error) => {
        if (error.code === NOT_FOUND) {
          throw new NotFoundException(
            both('Aucun litige en attente de décision sur cette commande', 'No dispute awaiting a decision on this order')
          );
        }
        throw unexpectedDbError(error);
      }
    );

    const [resolved] = await Promise.all([this.disputeFor(orderId), this.notify.disputeResolved(orderId)]);
    return resolved;
  }

  private async disputeFor(orderId: string) {
    const row = await unwrap<Record<string, unknown> | null>(
      this.db.from('disputes').select('*').eq('order_id', orderId).maybeSingle()
    );
    if (!row) throw new NotFoundException(both('Aucun litige sur cette commande', 'No dispute on this order'));
    return camelize(row);
  }

  // ── courier issues ────────────────────────────────────────────────────────

  /**
   * An incident, with what acting on it needs in view: the conversation with
   * the courier (0085), the order as a dispute shows it, and how to reach the
   * three people on it — a courier standing at a door is helped by a call to
   * the customer, not by a note.
   */
  async courierIssueDetail(orderId: string) {
    const page = await this.listCourierIssues({ limit: 1, offset: 0, orderId });
    const [row] = page.items as (Record<string, unknown> & CourierIssueEnds)[];
    if (!row) throw new NotFoundException(both('Aucun incident livreur sur cette commande', 'No courier issue on this order'));
    const ends = { ...row, orderId };
    // Who closed it is for the thread to read (nobody: the delivery did), not for the page.
    const issue: Record<string, unknown> = { ...row };
    delete issue.resolvedBy;
    const [context, contacts, threads, wait] = await Promise.all([
      this.disputeContext(orderId),
      this.orderContacts(orderId),
      loadCourierIssueThreads(this.db, [ends]),
      readAbsentWait(this.db, orderId),
    ]);
    return { ...issue, messages: threads.get(orderId) ?? courierIssueThread(ends), wait, context, contacts };
  }

  /**
   * The back office writes to the courier on their incident — an instruction,
   * a question — without closing it. The courier is told, and it becomes their
   * turn. Refused once the incident is closed.
   */
  async replyToCourierIssue(adminId: string, orderId: string, input: CourierIssueReplyInput) {
    await postCourierIssueMessage(this.db, { orderId, author: 'admin', authorId: adminId, body: input.body });
    await this.notify.courierIssueReplied(orderId);
    return this.courierIssueDetail(orderId);
  }

  async listCourierIssues(query: CourierIssueQuery): Promise<Page<unknown>> {
    // Same shape as `listDisputes`: the joins become embeds. `orders` and its
    // `vendors` are `!inner`; the delivery and its courier are not, because an
    // issue can be reported before a courier is assigned — a shop-not-ready
    // report can be filed before anyone accepts the run — and an issue screen
    // with no courier is still a valid one.
    let q = this.db
      .from('courier_issues')
      .select(
        `orderId:order_id, reason, message, status, at, resolvedAt:resolved_at,
         resolution, resolvedBy:resolved_by, awaitingCourier:awaiting_courier, automatic,
         orders!inner(
           orderStatus:status,
           deliveryAddressStreet:delivery_address_street,
           deliveryAddressCity:delivery_address_city,
           vendors!inner(vendorName:name),
           order_deliveries(courierId:courier_id, couriers(courierName:full_name))
         )`,
        { count: 'exact' }
      );

    if (query.status) q = q.eq('status', query.status);
    if (query.orderId) q = q.eq('order_id', query.orderId);

    const { data, count, error } = await q
      .order('at', { ascending: (query.dir ?? 'asc') === 'asc' })
      .order('order_id', { ascending: true })
      .range(query.offset, query.offset + query.limit - 1);
    if (error) throw unexpectedDbError(error);

    return {
      items: (data ?? []).map((r: any) => {
        const order = one<any>(r.orders);
        const vendor = one<any>(order?.vendors);
        const delivery = one<any>(order?.order_deliveries);
        const courier = one<any>(delivery?.couriers);
        return {
          orderId: r.orderId,
          reason: r.reason,
          message: r.message,
          status: r.status,
          at: r.at,
          resolvedAt: r.resolvedAt,
          // How it was closed, and by whom: nobody, when the delivery closed it (0085).
          resolution: r.resolution ?? null,
          resolvedBy: r.resolvedBy ?? null,
          // On an open incident: true when the back office wrote last and the courier is to answer.
          awaitingCourier: Boolean(r.awaitingCourier),
          // Opened by the wait at a door nobody answered: `message` is a stored sentence, not the courier's words.
          automatic: Boolean(r.automatic),
          orderStatus: order?.orderStatus,
          deliveryAddressStreet: order?.deliveryAddressStreet,
          deliveryAddressCity: order?.deliveryAddressCity,
          vendorName: vendor?.vendorName,
          // Joined through the delivery, since a courier issue is keyed by
          // order. Null when the report predates an assignment.
          courierId: delivery?.courierId ?? null,
          courierName: courier?.courierName ?? null,
        };
      }),
      total: count ?? 0,
      limit: query.limit,
      offset: query.offset,
    };
  }

  /**
   * Close a courier's report.
   *
   * Note what this deliberately does **not** do: it does not touch the order's
   * status. A courier standing outside a locked building still has someone's
   * dinner, and the order is not resolved until it is somewhere — the mock made
   * exactly this argument and it survives. Closing the report says a human dealt
   * with the courier, not that the delivery happened.
   *
   * The note is the answer the courier reads (`resolution`, 0085), and they are
   * told it is there.
   */
  async resolveCourierIssue(adminId: string, orderId: string, input: ResolveCourierIssueInput) {
    // Same one-transaction guarantee as `resolveDispute`: the resolution and
    // its audit entry, or neither. The note is kept beside the courier's own
    // message, never over it — what they reported is evidence.
    const row = await unwrapRpc<Record<string, unknown>>(
      this.db.rpc('admin_resolve_courier_issue', {
        p_admin_id: adminId,
        p_order_id: orderId,
        p_note: input.note,
      }),
      (error) => {
        if (error.code === NOT_FOUND) {
          throw new NotFoundException(both('Aucun incident livreur ouvert sur cette commande', 'No open courier issue on this order'));
        }
        throw unexpectedDbError(error);
      }
    );
    await this.notify.courierIssueResolved(orderId);
    return camelize(row);
  }

  // ── shop issues ───────────────────────────────────────────────────────────

  /** Same projection as the queue, for the same reason as `disputeDetail`. */
  /**
   * A report, with what acting on it needs in view: the order (as a dispute
   * shows it) and how to reach the three people on it. A shop that writes
   * "I will explain in a call" has said where the rest of the report is.
   */
  async shopIssueDetail(orderId: string) {
    const page = await this.listShopIssues({ limit: 1, offset: 0, orderId });
    const [row] = page.items as Record<string, unknown>[];
    if (!row) throw new NotFoundException(both('Aucun signalement de la boutique sur cette commande', 'No shop issue on this order'));
    // The report's own photos go out in the first line of the thread, signed: not as bare paths.
    const { attachments, ...report } = row as Record<string, unknown> & ShopIssueEnds;
    const ends = { ...(report as unknown as ShopIssueEnds), attachments, orderId };
    const [context, contacts, threads] = await Promise.all([
      this.disputeContext(orderId),
      this.orderContacts(orderId),
      loadShopIssueThreads(this.db, [ends], this.logger),
    ]);
    // The conversation: the shop's first words, what was said since, the closing answer (0082), photos signed (0083).
    return { ...report, messages: threads.get(orderId) ?? shopIssueThread(ends), context, contacts };
  }

  /**
   * Somewhere to put one photo the back office sends the shop on its report.
   * Only on an order that has a report: an upload slot is not handed out for
   * any order id a caller can name.
   */
  async shopIssueUpload(orderId: string, input: ShopIssueUploadInput) {
    const { data, error } = await this.db.from('vendor_issues').select('order_id').eq('order_id', orderId).maybeSingle();
    if (error) throw unexpectedDbError(error);
    if (!data) throw new NotFoundException(both('Aucun signalement de la boutique sur cette commande', 'No shop issue on this order'));
    return createShopIssueUpload(this.db, orderId, input);
  }

  /**
   * The back office writes to the shop on its report — a question, or word of
   * what is being done — without closing it. The shop is told, and it becomes
   * its turn: the report leaves the count of those waiting on the platform
   * until the shop answers. Refused once the report is closed.
   */
  async replyToShopIssue(adminId: string, orderId: string, input: ShopIssueMessageInput) {
    const attachments = await assertShopIssueAttachments(this.db, orderId, input.attachments, this.logger);
    await postShopIssueMessage(this.db, { orderId, author: 'admin', authorId: adminId, body: input.body, attachments });
    await this.notify.shopIssueReplied(orderId);
    return this.shopIssueDetail(orderId);
  }

  /**
   * The shop, the customer and the courier of an order, with a way to reach
   * each: the shop's contact from its registration and its owner's email, the
   * customer's account email and phone, the courier's phone. Never fails the
   * page: like the order context, it is there to help.
   */
  private async orderContacts(orderId: string) {
    const { data, error } = await this.db
      .from('orders')
      .select(
        `customerId:customer_id, customerName:customer_name,
         vendors!inner(id, name, ownerId:owner_id, vendor_registrations(contactName:contact_name, contactPhone:contact_phone)),
         order_deliveries(couriers(id, fullName:full_name, phone))`
      )
      .eq('id', orderId)
      .maybeSingle();
    if (error || !data) {
      if (error) this.logger.warn(`Contacts for order ${orderId} could not be read: ${error.message}`);
      return null;
    }
    const order = data as Record<string, any>;
    const vendor = one<any>(order.vendors);
    const registration = one<any>(vendor?.vendor_registrations);
    const courier = one<any>(one<any>(order.order_deliveries)?.couriers);

    const ids = [vendor?.ownerId, order.customerId].filter((id): id is string => Boolean(id));
    const { data: accounts, error: authError } = ids.length
      ? await this.db.rpc('admin_auth_users', { p_ids: ids })
      : { data: [], error: null };
    if (authError) this.logger.warn(`Account contacts for order ${orderId} could not be read: ${authError.message}`);
    const account = (id: string | null | undefined) =>
      (accounts as { id: string; email: string | null; phone: string | null }[] | null)?.find((a) => a.id === id);
    const owner = account(vendor?.ownerId);
    const customer = account(order.customerId);

    return {
      shop: {
        id: vendor?.id ?? null,
        name: vendor?.name ?? null,
        contactName: registration?.contactName || null,
        phone: registration?.contactPhone || owner?.phone || null,
        email: owner?.email || null,
      },
      customer: {
        id: order.customerId ?? null,
        name: order.customerName || null,
        phone: customer?.phone || null,
        email: customer?.email || null,
      },
      courier: courier ? { id: courier.id, name: courier.fullName ?? null, phone: courier.phone || null } : null,
    };
  }

  /**
   * What shops reported, for the back office — the courier queue's shape, with
   * the shop where that one has the courier. The delivery and its courier are
   * embedded too, and not `!inner`: half of what a shop reports is about a
   * courier, and a courier who never came was never assigned.
   */
  async listShopIssues(query: ShopIssueQuery): Promise<Page<unknown>> {
    let q = this.db
      .from('vendor_issues')
      .select(
        `orderId:order_id, reason, message, status, at, resolution, resolvedAt:resolved_at, awaitingShop:awaiting_shop, attachments,
         orders!inner(
           orderStatus:status,
           customerName:customer_name,
           totalCad:total_cad,
           vendors!inner(vendorId:id, vendorName:name),
           order_deliveries(courierId:courier_id, couriers(courierName:full_name))
         )`,
        { count: 'exact' }
      );

    if (query.status) q = q.eq('status', query.status);
    if (query.orderId) q = q.eq('order_id', query.orderId);

    const { data, count, error } = await q
      .order('at', { ascending: (query.dir ?? 'asc') === 'asc' })
      .order('order_id', { ascending: true })
      .range(query.offset, query.offset + query.limit - 1);
    if (error) throw unexpectedDbError(error);

    return {
      items: (data ?? []).map((r: any) => {
        const order = one<any>(r.orders);
        const vendor = one<any>(order?.vendors);
        const delivery = one<any>(order?.order_deliveries);
        const courier = one<any>(delivery?.couriers);
        return {
          orderId: r.orderId,
          reason: r.reason,
          message: r.message,
          status: r.status,
          at: r.at,
          resolution: r.resolution ?? null,
          resolvedAt: r.resolvedAt,
          // On an open report: true when the back office wrote last and the shop is to answer.
          awaitingShop: Boolean(r.awaitingShop),
          // The paths of the photos sent with the report: the detail turns them into links.
          attachments: (r.attachments ?? []) as string[],
          orderStatus: order?.orderStatus,
          customerName: order?.customerName ?? null,
          totalCad: order?.totalCad == null ? null : Number(order.totalCad),
          vendorId: vendor?.vendorId,
          vendorName: vendor?.vendorName,
          courierId: delivery?.courierId ?? null,
          courierName: courier?.courierName ?? null,
        };
      }),
      total: count ?? 0,
      limit: query.limit,
      offset: query.offset,
    };
  }

  /**
   * Close a shop's report, with what was done about it. The resolution and its
   * audit entry, or neither (`admin_resolve_vendor_issue`); the note is kept
   * beside the shop's own words and is what the shop reads as the answer. The
   * order is not touched. The shop is told: unlike a courier at a door, it is
   * waiting for an answer.
   */
  async resolveShopIssue(adminId: string, orderId: string, input: ResolveShopIssueInput) {
    const row = await unwrapRpc<Record<string, unknown>>(
      this.db.rpc('admin_resolve_vendor_issue', {
        p_admin_id: adminId,
        p_order_id: orderId,
        p_note: input.note,
      }),
      (error) => {
        if (error.code === NOT_FOUND) {
          throw new NotFoundException(
            both('Aucun signalement ouvert de la boutique sur cette commande', 'No open shop issue on this order')
          );
        }
        throw unexpectedDbError(error);
      }
    );
    await this.notify.shopIssueResolved(orderId);
    return camelize(row);
  }

  // ── supervision ───────────────────────────────────────────────────────────

  /**
   * The platform at a glance (CDC §04's "supervision générale").
   *
   * Counts only — the money view belongs to Phase 7's merchant analytics, which
   * has the commission model to compute against. What is here is what a
   * back-office landing page needs to decide where to look next: how much is
   * queued, and how much is stuck.
   */
  /**
   * One area's KPIs — the numbers above its list (`admin_insights`, `0044`).
   * The controller gates each area behind that area's own view permission.
   */
  async insights(area: InsightsArea): Promise<Record<string, unknown>> {
    return unwrap<Record<string, unknown>>(this.db.rpc('admin_insights', { p_area: area }));
  }

  async stats() {
    // Twelve scalar subqueries in one round trip. Rebuilt as PostgREST calls
    // this would be twelve requests, and the Montreal-midnight boundary in
    // `ordersToday` — which was a real over-count once — would have to be
    // recomputed client-side against a moving target. See `admin_stats`.
    //
    // Plus the support inbox's count, read here rather than added to the SQL
    // function: one cheap indexed count beside it, no migration to the
    // function's body. Escalated means a customer handed the thread to the team.
    const [stats, supportWaiting, shopIssuesOpen, payoutsRefused, courierChangesPending] = await Promise.all([
      unwrap<Record<string, number>>(this.db.rpc('admin_stats')),
      this.db
        .from('support_conversations')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'escalated')
        .then(({ count, error }) => {
          if (error) throw unexpectedDbError(error);
          return count ?? 0;
        }),
      // What shops reported, still open, and where it is the platform's turn —
      // a report waiting on the shop's answer is nobody's work here (0082).
      // Beside the function, like the support count. Zero against a database
      // the migrations have not reached: a badge must not take the whole back
      // office down.
      this.db
        .from('vendor_issues')
        .select('order_id', { count: 'exact', head: true })
        .eq('status', 'open')
        .eq('awaiting_shop', false)
        .then(({ count, error }) => (error ? 0 : (count ?? 0))),
      // Couriers and shops whose payout Stripe refused for want of balance.
      // They go again on their own; the badge is there until they have.
      this.payoutRetry ? this.payoutRetry.refusedCount() : Promise.resolve(0),
      // Changes couriers asked to their approved files and nobody has decided
      // (migration 0084). Zero against a database without the table, like the others.
      this.db
        .from('courier_change_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending')
        .then(({ count, error }) => (error ? 0 : (count ?? 0))),
    ]);
    return { ...stats, supportWaiting, shopIssuesOpen, payoutsRefused, courierChangesPending };
  }

  /**
   * Orders, unscoped — the back office sees every shop.
   *
   * ⚠️ **Breaking change, 2026-09-03.** This was `recentOrders()`, returning a
   * bare array with `totalCad` as the raw `numeric` string. It now returns the
   * same `Page<T>` envelope every other list on this controller returns, with
   * money as numbers. Two reasons it was worth breaking:
   *
   *   - A bare array carries no `total`, so a paginated table cannot render a
   *     page count. Every other admin list already had one; leaving this the
   *     exception guaranteed someone would special-case it badly.
   *   - `totalCad` as a string is a live bug, not a style preference — a
   *     column the dashboard sorts on collates as text, putting `$9.00` above
   *     `$85.00`.
   *
   * Safe to break because the only consumer is the admin dashboard, which was
   * still running entirely on its own localStorage mock and had never called
   * this route. Deliberately no `?envelope=false` escape hatch: it would be
   * permanent.
   */
  async listOrders(query: OrderListQuery): Promise<Page<AdminOrderListItem>> {
    // An RPC because the filter spans a joined table (`vendors.name`) and
    // prefix-matches the order id as text — PostgREST's `.or()` reaches
    // neither. Escaping stays here: `containsPattern` is what stops a literal
    // `%` matching the whole table.
    const pattern = query.search ? containsPattern(query.search) : null;
    const idPrefix = query.search ? escapeLikePattern(query.search.toLowerCase()) + '%' : null;

    const page = await unwrap<{ items: AdminOrderListItem[]; total: number }>(
      this.db.rpc('admin_list_orders', {
        p_status: query.status ?? undefined,
        p_vendor_id: query.vendorId ?? undefined,
        p_search: pattern ?? undefined,
        p_id_prefix: idPrefix ?? undefined,
        p_limit: query.limit,
        p_offset: query.offset,
        p_sort: query.sort,
        p_dir: query.dir,
      })
    );

    return { items: page.items, total: page.total, limit: query.limit, offset: query.offset };
  }

  /**
   * The back office's typeahead, across shops, couriers, orders and accounts.
   *
   * Returns a **bare array**, not a `Page<T>` — a typeahead has no pagination,
   * and the envelope would be three fields of noise. This is the one endpoint
   * here where that is right.
   *
   * Result order is vendors, couriers, orders, users, so a grouped renderer
   * needs no sort of its own.
   */
  async search(query: AdminSearchQuery): Promise<AdminSearchResult[]> {
    // Mandatory, and this is the endpoint most likely to receive a literal `%`:
    // a bare `%${q}%` would match every row in all four tables.
    const pattern = containsPattern(query.q);
    // An id fragment is prefix-matched — that is what a paste of the truncated
    // id the UI displays looks like, and a prefix is the only id match an index
    // can serve. `ilike '%…%'` on a uuid cast to text is a guaranteed full scan.
    const idPrefix = looksLikeIdFragment(query.q) ? escapeLikePattern(query.q.toLowerCase()) + '%' : null;

    // ⚠️ SECURITY DEFINER, because the account branch reads `auth.users` and
    // only `postgres` holds SELECT there — the old Drizzle connection was
    // `postgres` and this one is `service_role`. See the migration.
    return unwrap<AdminSearchResult[]>(
      this.db.rpc('admin_search', {
        p_pattern: pattern,
        p_id_prefix: idPrefix ?? undefined,
        p_per_type: query.perType,
      })
    );
  }

  /**
   * The dashboard's landing page: money, momentum, and the queues, for a
   * chosen window.
   *
   * Cancelled orders are excluded from every metric here — they represent no
   * business having happened, and counting them would flatter every figure.
   * Refunded ones are counted at full value, with `refundedCad` reported
   * alongside; see `AdminOverviewStats`.
   */
  async overview(range: OverviewRange): Promise<AdminOverviewStats> {
    // `overviewWindow` stays the authority on what "the last N days" means in
    // Montreal; the SQL is handed the bounds rather than recomputing them, so
    // there is one calendar rather than two.
    const window = overviewWindow(range, new Date());
    const { curStart, curEnd, prevStart, days } = window;

    // One call. The aggregate is `filter (where …)` over two windows, a
    // `generate_series` LEFT JOIN and a group-by ordered on a sum — none of
    // which PostgREST can express, and which as separate requests would be a
    // dozen round trips for one landing page.
    const raw = await unwrap<{
      totals: Record<string, number> | null;
      series: { date: string; gmv: number; orders: number }[];
      topVendors: { vendorId: string; name: string; vendorType: string; revenueCad: number; orderCount: number }[];
      byVertical: Record<string, number>;
      queues: Record<string, number>;
    }>(
      this.db.rpc('admin_overview', {
        p_cur_start: curStart.toISOString(),
        p_cur_end: curEnd.toISOString(),
        p_prev_start: prevStart.toISOString(),
        p_day_from: days[0],
        p_day_to: days[days.length - 1],
      })
    );

    const t = raw.totals ?? {};
    const gmvCad = t.gmvCad ?? 0;
    const orderCount = t.orderCount ?? 0;
    const seriesRows = raw.series ?? [];

    // A silent off-by-one here would misalign every bar with its label, so it
    // is asserted rather than hoped for. `generate_series` over `::date` is
    // DST-immune; over `timestamptz` it is not, which is why the cast matters.
    if (seriesRows.length !== range) {
      throw new Error(`Overview series returned ${seriesRows.length} buckets for a ${range}-day range`);
    }

    return {
      range,
      from: curStart.toISOString(),
      to: curEnd.toISOString(),

      gmvCad,
      gmvDeltaPct: deltaPct(gmvCad, t.prevGmvCad ?? 0),
      orderCount,
      orderDeltaPct: deltaPct(orderCount, t.prevOrderCount ?? 0),
      commissionRevenueCad: t.commissionRevenueCad ?? 0,
      refundedCad: t.refundedCad ?? 0,
      averageOrderValueCad: orderCount === 0 ? 0 : round2(gmvCad / orderCount),

      series: seriesRows,
      topVendors: raw.topVendors ?? [],
      // Both verticals always present, backfilled with 0 — otherwise the chart
      // grows and shrinks a category as the range changes.
      ordersByVertical: (['grocery', 'restaurant'] as const).map((vertical) => ({
        vertical,
        orders: raw.byVertical?.[vertical] ?? 0,
      })),

      queues: raw.queues,
    } as AdminOverviewStats;
  }

  /**
   * One order, whole — the arbitration view. Everything a human needs to decide
   * a dispute without opening a second screen: what was bought, what was
   * charged, who carried it, and what each party has said.
   *
   * Uses Drizzle's **relational** query builder (`db.query.*`) rather than the
   * explicit `.select()` builder the rest of this file uses. That is
   * deliberate, and it is the one place here it earns the inconsistency: six
   * hand-written left joins would fan the item rows against the status-history
   * rows into a cartesian product that then has to be de-duplicated in TS —
   * exactly the bug the relational builder exists to prevent. `createDbClient`
   * already passes `{ schema }` to `drizzle()`, so the relations are available.
   */
  async orderDetail(id: string): Promise<AdminOrderDetail> {
    // PostgREST embeds are the direct equivalent of the relational builder's
    // `with`, and they solve the same problem it was chosen for: six hand-written
    // left joins would fan the item rows against the status-history rows into a
    // cartesian product needing de-duplication in TS.
    const fetched = await unwrap<any>(
      this.db
        .from('orders')
        .select(
          `*,
           vendor:vendors!inner(id, name, slug, vendorType:vendor_type, city,
                                addressStreet:address_street, addressPostalCode:address_postal_code),
           customer:profiles(id, fullName:full_name, avatarUrl:avatar_url, memberSince:member_since),
           items:order_items(*),
           statusHistory:order_status_history(status, at),
           dispute:disputes(*),
           courierIssue:courier_issues(*),
           delivery:order_deliveries(*,
             courier:couriers(id, fullName:full_name, phone, vehicle),
             proof:delivery_proofs(*))`
        )
        .eq('id', id)
        // A timeline read backwards is not a timeline.
        .order('at', { referencedTable: 'order_status_history', ascending: true })
        .maybeSingle()
    );

    if (!fetched) throw new NotFoundException(both('Commande introuvable', 'Order not found'));
    const row = camelize<any>(fetched);
    // PostgREST decides an embed's cardinality from the schema's constraints,
    // so a 1:1 relation may arrive as an object or a one-element array — see
    // `db/embed.ts`.
    const customer = one<any>(row.customer);
    const vendor = one<any>(row.vendor);
    const dispute = one<any>(row.dispute);
    const courierIssue = one<any>(row.courierIssue);
    // What the shop reported on this order, read on its own rather than
    // embedded above: an embed of a table the database does not have yet fails
    // the whole read, and an order's file must open before migration `0068`
    // reaches the database as well as after.
    const shopIssue = await this.db
      .from('vendor_issues')
      .select('reason, message, at, status, resolution, resolvedAt:resolved_at')
      .eq('order_id', id)
      .maybeSingle()
      .then(({ data, error }) => (error ? null : data));
    const delivery = one<any>(row.delivery);

    // Read apart from the main query on purpose: an embed of a table the
    // database does not have yet fails the whole read, and the order page is
    // the one staff open when something is already going wrong.
    const [releases, cancelledByName, shopKeepsCad, customerReportedAt, holder] = await Promise.all([
      this.releasesOf(id),
      row.cancelledById ? this.nameOf(row.cancelledById) : Promise.resolve(null),
      row.status === 'cancelled' ? this.saleKeptOn(id) : Promise.resolve(null),
      row.status === 'out_for_delivery' ? this.customerReportedAt(id) : Promise.resolve(null),
      row.handoverAt && row.handoverCourierId ? this.courierContact(row.handoverCourierId) : Promise.resolve(null),
    ]);

    return {
      id: row.id,
      status: row.status,
      createdAt: row.createdAt,
      stripePaymentIntentId: row.stripePaymentIntentId,

      customer: customer ?? null,
      customerName: row.customerName,

      vendor: vendor,

      items: (row.items ?? []).map((item: any) => ({
        id: item.id,
        productId: item.productId,
        name: item.name,
        qty: item.qty,
        unitPriceCad: num(item.unitPriceCad),
        // Computed here so every reader agrees: the client multiplying a
        // string price by a quantity is how a receipt starts disagreeing with
        // its own total.
        lineTotalCad: Math.round(num(item.unitPriceCad) * item.qty * 100) / 100,
      })),

      totals: {
        subtotalCad: num(row.subtotalCad),
        gstCad: num(row.gstCad),
        qstCad: num(row.qstCad),
        deliveryFeeCad: num(row.deliveryFeeCad),
        pointsRedeemed: row.pointsRedeemed,
        pointsDiscountCad: numOrNull(row.pointsDiscountCad),
        couponCode: row.couponCode,
        couponDiscountCad: numOrNull(row.couponDiscountCad),
        totalCad: num(row.totalCad),
      },

      // Null rather than a zeroed object: "never refunded" and "refunded $0"
      // are different facts and the UI renders them differently.
      refund:
        row.refundedAt === null
          ? null
          : {
              refundedAt: row.refundedAt,
              refundAmountCad: numOrNull(row.refundAmountCad),
              stripeRefundId: row.stripeRefundId,
              refundReason: row.refundReason,
            },

      receipt: { number: formatReceiptNumber(row.receiptNumber), emailedAt: row.receiptEmailedAt ?? null },

      // Who ended it and why. `by` is null on an order cancelled before the
      // app recorded it — the UI then says only that it was cancelled.
      cancellation:
        row.status === 'cancelled'
          ? {
              at: row.cancelledAt ?? null,
              by: row.cancelledBy ?? null,
              byName: cancelledByName,
              reason: row.cancelReason ?? null,
              note: row.cancelNote ?? null,
              // Cancelled after the courier left with it, the shop keeping its sale (migration 0087).
              shopKeepsCad,
              // …and recorded against that courier as not delivered.
              courierAtFault: releases.some((release) => release.reason === 'not_delivered'),
            }
          : null,

      // The customer said the order had not arrived, while it was on the road (migration 0087).
      customerReportedAt,

      // Its courier broke down and another was sent (migration 0088).
      handover: row.handoverAt
        ? {
            at: row.handoverAt,
            lat: row.handoverLat == null ? null : Number(row.handoverLat),
            lng: row.handoverLng == null ? null : Number(row.handoverLng),
            pending: row.status === 'ready',
            courier: holder,
          }
        : null,

      releases,

      deliveryAddress: {
        label: row.deliveryAddressLabel,
        street: row.deliveryAddressStreet,
        city: row.deliveryAddressCity,
        postalCode: row.deliveryAddressPostalCode,
        lat: row.deliveryAddressLat,
        lng: row.deliveryAddressLng,
      },

      // The back office sees all of it, door code included: it is what a
      // courier stuck outside a building calls support about.
      deliveryInstructions: {
        unit: row.deliveryUnit ?? null,
        doorCode: row.deliveryDoorCode ?? null,
        notes: row.deliveryNotes ?? null,
        dropoff: row.deliveryDropoff ?? 'hand',
      },

      statusHistory: (row.statusHistory ?? []).map((h: any) => ({ status: h.status, at: h.at })),

      delivery: delivery
        ? {
            courier: one<any>(delivery.courier) ?? null,
            acceptedAt: delivery.acceptedAt,
            pickedUpAt: delivery.pickedUpAt,
            deliveredAt: delivery.deliveredAt,
            pickupEtaMin: delivery.pickupEtaMin,
            dropoffEtaMin: delivery.dropoffEtaMin,
            distanceKm: num(delivery.distanceKm),
            tipCad: num(delivery.tipCad),
            earningsCad: num(delivery.earningsCad),
            paidOutAt: delivery.paidOutAt,
            // The courier said they cannot go on (migration 0088): why, and where they were.
            handoverRequest: delivery.handoverRequestedAt
              ? {
                  at: delivery.handoverRequestedAt,
                  reason: delivery.handoverReason ?? null,
                  note: delivery.handoverNote ?? null,
                  lat: delivery.handoverLat == null ? null : Number(delivery.handoverLat),
                  lng: delivery.handoverLng == null ? null : Number(delivery.handoverLng),
                }
              : null,
            proof: one<any>(delivery.proof)
              ? {
                  method: one<any>(delivery.proof).method,
                  imagePath: one<any>(delivery.proof).imagePath,
                  note: one<any>(delivery.proof).note,
                  at: one<any>(delivery.proof).at,
                }
              : null,
            // `pin` is intentionally dropped here — see AdminOrderDetail.
          }
        : null,

      dispute: dispute
        ? {
            reason: dispute.reason,
            message: dispute.message,
            openedAt: dispute.openedAt,
            status: dispute.status,
            merchantReply: dispute.merchantReply,
            answeredAt: dispute.answeredAt,
            resolvedAt: dispute.resolvedAt,
          }
        : null,

      courierIssue: courierIssue
        ? {
            reason: courierIssue.reason,
            message: courierIssue.message,
            at: courierIssue.at,
            status: courierIssue.status,
            resolvedAt: courierIssue.resolvedAt,
          }
        : null,

      shopIssue: shopIssue as AdminOrderDetail['shopIssue'],
    };
  }

  /**
   * Every courier who held this order and no longer does, oldest first: handed
   * back before pickup, or released when the order was cancelled. Empty, not an
   * error, against a database older than `0054_order_cancellation.sql`.
   */
  private async releasesOf(orderId: string): Promise<AdminOrderDetail['releases']> {
    const { data, error } = await this.db
      .from('delivery_releases')
      .select('*, courier:couriers(id, fullName:full_name)')
      .eq('order_id', orderId)
      .order('released_at', { ascending: true });
    if (error) return [];
    return (data ?? []).map((row: any) => {
      const courier = one<any>(row.courier);
      return {
        courier: courier ? { id: courier.id, fullName: courier.fullName } : null,
        reason: row.reason,
        note: row.note,
        acceptedAt: row.accepted_at,
        pickedUpAt: row.picked_up_at,
        releasedAt: row.released_at,
        // Absent from a database older than 0088: nothing was paid for an ended run there.
        payCad: Number(row.pay_cad ?? 0),
        doneKm: row.done_km == null ? null : Number(row.done_km),
      };
    });
  }

  /**
   * What the shop is owed for a cancelled order whose sale it keeps, or null.
   * Null too against a database older than 0087: nothing was kept there.
   */
  private async saleKeptOn(orderId: string): Promise<number | null> {
    const { data, error } = await this.db.from('order_settlements').select('*').eq('order_id', orderId).maybeSingle();
    const row = data as { sale_kept_at?: string | null; share_cad: number | string; refund_cad: number | string } | null;
    if (error || !row?.sale_kept_at) return null;
    return roundCad(Number(row.share_cad) - Number(row.refund_cad));
  }

  /** A courier's name and phone, for the order page — or null when the file is gone. */
  private async courierContact(courierId: string): Promise<{ id: string; fullName: string; phone: string | null } | null> {
    const { data, error } = await this.db.from('couriers').select('id, fullName:full_name, phone').eq('id', courierId).maybeSingle();
    if (error || !data) return null;
    const courier = data as { id: string; fullName: string; phone: string | null };
    return { id: courier.id, fullName: courier.fullName, phone: courier.phone ?? null };
  }

  /** When the customer said this order had not arrived, or null. */
  private async customerReportedAt(orderId: string): Promise<string | null> {
    const { data, error } = await this.db.from('order_deliveries').select('*').eq('order_id', orderId).maybeSingle();
    if (error) return null;
    return (data as { customer_reported_at?: string | null } | null)?.customer_reported_at ?? null;
  }

  private async nameOf(userId: string): Promise<string | null> {
    const { data } = await this.db.from('profiles').select('fullName:full_name').eq('id', userId).maybeSingle();
    return (data as { fullName: string | null } | null)?.fullName ?? null;
  }
}

/** Private bucket of delivery proofs (`courier/delivery.service.ts` writes it); read here through a signed link. */
const DELIVERY_PROOFS_BUCKET = 'delivery-proofs';

/** `admin_resolve_dispute` / `admin_resolve_courier_issue` raise this when nothing matched. */
const NOT_FOUND = 'SGB05';

/**
 * ⚠️ Never let `error.message` reach the client: PostgREST echoes constraint
 * names, columns and sometimes offending values. The detail goes to the log.
 */
function unexpectedDbError(error: PostgrestError): Error {
  console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
  return new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
}
