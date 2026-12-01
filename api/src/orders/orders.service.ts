import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { PostgrestError } from '@supabase/supabase-js';

import type { ReportShopIssueInput, ShopIssueMessageInput, ShopIssueUploadInput } from '../admin/dto/admin.dto.js';
import { assertShopIssueAttachments, createShopIssueUpload, postShopIssueMessage, readShopIssue } from './shop-issue-thread.js';
import { camelize } from '../db/case.js';
import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { unwrap, unwrapRpc } from '../db/unwrap.js';
import type { Page } from '../catalog/dto/query.dto.js';
import type {
  CancelOrderInput,
  CartInput,
  DisputeMessageInput,
  OpenDisputeInput,
  OrderQuery,
  PlaceOrderInput,
  ReplyDisputeInput,
  SubmitReviewInput,
} from './dto/order.dto.js';
import { OrderCancellationService } from './order-cancellation.service.js';
import {
  assertDisputeAttachments,
  createDisputeUpload,
  DISPUTE_CLOSED,
  DISPUTE_FULL,
  type DisputeUploadInput,
} from './dispute-thread.js';
import { hydrateOrders } from './order-view.js';
import { ordersPulse, type OrdersPulse, type PulseRow } from './orders-pulse.js';
import { assertTransition, isActiveStatus, type OrderStatus, STATUS_MOVED_MEANWHILE, type StatusActor } from './order-status.js';
import { priceDelivery, priceOrder, roundCad, toStripeAmount, type PricedLine, type PricedOrder } from './pricing.js';
import { PaymentsService } from './payments.service.js';
import { ReceiptsService } from './receipts/receipts.service.js';
import { SettlementsService } from './settlements.service.js';
import { closedShopMessage, nextOpening, type ShopHours } from './shop-hours.js';
import { CouponsService } from '../loyalty/coupons.service.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import { SettingsService } from '../loyalty/settings.service.js';
import { NotifyService } from '../notifications/notify.service.js';
import { isBanned } from '../auth/banned.js';
import { containsPattern } from '../common/sql/like.js';
import { orIlike } from '../common/sql/postgrest.js';
import { GeoService } from '../geo/geo.service.js';
import type { DeliveryRoute } from '../geo/route.js';
import { type Bilingual, both } from '../common/i18n/bilingual.js';
import { notReceivedDelayMin, notReceivedFrom } from './not-received.js';

/**
 * A cart line the shop cannot sell as asked — withdrawn (`available` 0), or
 * fewer left than `requested`. Sent to the app as `details.items` of an
 * `items_unavailable` refusal.
 */
interface RefusedLine {
  productId: string;
  name: string;
  requested: number;
  available: number;
  withdrawn: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly payments: PaymentsService,
    private readonly loyalty: LoyaltyService,
    private readonly coupons: CouponsService,
    private readonly settings: SettingsService,
    private readonly notify: NotifyService,
    private readonly receipts: ReceiptsService,
    private readonly cancellation: OrderCancellationService,
    private readonly settlements: SettlementsService,
    private readonly geo: GeoService
  ) {}

  // ── pricing ───────────────────────────────────────────────────────────────

  /**
   * Price a cart from the server's own records — the single place that decides
   * what an order is worth, used by the quote endpoint, by intent creation, and
   * again when the order is finally written.
   *
   * Everything is looked up rather than accepted: line prices from the
   * catalogue as it stands *now*, the shop's coordinates and the shopper's
   * address from their rows, the points balance from the ledger. The client
   * supplies ids and quantities and nothing else.
   *
   * `requireOpen` refuses a shop that is closed right now. It is asked for by
   * the two steps that come *before* the money moves — the quote and the
   * PaymentIntent — so a shopper is told before they pay, and is never charged
   * for an order the shop is not there to take. It is deliberately not asked
   * for when the order is written: by then the card has been charged, and a
   * shopper who paid at 20:59 for a shop closing at 21:00 gets their order
   * rather than a charge and a refund over a few seconds.
   */
  private async quote(
    customerId: string,
    cart: CartInput,
    opts: { requireOpen: boolean; route?: DeliveryRoute; paid?: { feeCad?: number; courierFareCad?: number } }
  ) {
    const vendor = await unwrap<VendorRow | null>(
      this.db
        .from('vendors')
        // `is_open` is a PostgREST computed column (`public.is_open(vendors)`):
        // the shop's posted hours against the database's clock, in Montréal
        // time — the same answer the catalogue and the shop page show. Cast
        // because a computed column is not in the generated row type.
        .select('id, name, status, lat:address_lat, lng:address_lng, isOpen:is_open' as never)
        .eq('id', cart.vendorId)
        .maybeSingle() as never
    );
    if (!vendor) throw new NotFoundException(both('Boutique introuvable', 'Vendor not found'));
    // A shop the platform has not vouched for, or has taken offline, cannot
    // take orders — the same rule the catalogue browse applies, restated here
    // because a client could hold a vendor id from before a suspension.
    if (vendor.status !== 'approved') throw new ForbiddenException(both(
      'Cette boutique ne prend pas de commandes pour le moment',
      'This shop is not currently accepting orders'
    ));

    if (opts.requireOpen && !vendor.isOpen) {
      // Only read once the answer is no: the hours are for the sentence, not for the decision.
      const hours = await unwrap<ShopHours[]>(
        this.db.from('vendor_hours').select('day, open, close, closed').eq('vendor_id', vendor.id)
      );
      throw new ConflictException(closedShopMessage(vendor.name, nextOpening(hours)));
    }

    const address = await unwrap<AddressRow | null>(
      this.db
        .from('addresses')
        .select('label, street, city, postalCode:postal_code, lat, lng, unit, doorCode:door_code, deliveryNotes:delivery_notes, dropoff')
        .eq('id', cart.addressId)
        .eq('profile_id', customerId)
        .maybeSingle()
    );
    // A 404 rather than a 403: an address id you don't own should not be
    // confirmed to exist. Same rule as `AddressesService.findOwned`.
    if (!address) throw new NotFoundException(both('Adresse introuvable', 'Address not found'));

    const productIds = cart.items.map((i) => i.productId);
    if (new Set(productIds).size !== productIds.length) {
      // Two lines for one product would price correctly but write a duplicate
      // order line, and the merchant's picking list would read as two items.
      throw new BadRequestException(both(
        'Le même produit figure plusieurs fois dans le panier',
        'The same product appears more than once in the cart'
      ));
    }

    const rows = await unwrap<ProductRow[]>(
      this.db
        .from('products')
        .select(
          'id, vendorId:vendor_id, name, priceCad:price_cad, stockQty:stock_qty, isAvailable:is_available, hiddenAt:hidden_at'
        )
        .in('id', productIds)
    );

    const byId = new Map(rows.map((r) => [r.id, r]));
    // Every line the shop cannot sell as asked, not only the first: the app
    // lists them together, with what is left of each, so the shopper fixes the
    // cart once instead of meeting a new refusal on every tap.
    const refused: RefusedLine[] = [];
    const lines: PricedLine[] = [];
    for (const item of cart.items) {
      const product = byId.get(item.productId);
      if (!product) throw new NotFoundException(both(`Produit ${item.productId} introuvable`, `Product ${item.productId} not found`));
      // One vendor per order (resolved 2026-09-03, see the plan doc). A cart
      // spanning two shops is refused here rather than silently priced against
      // one shop's delivery distance.
      if (product.vendorId !== cart.vendorId) {
        throw new BadRequestException(both(`« ${product.name} » n’est pas vendu par cette boutique`, `"${product.name}" is not sold by this shop`));
      }
      // Hidden by the back office reads, to the shopper, exactly like withdrawn.
      const withdrawn = !product.isAvailable || Boolean(product.hiddenAt);
      if (withdrawn || product.stockQty < item.qty) {
        refused.push({
          productId: product.id,
          name: product.name,
          requested: item.qty,
          available: withdrawn ? 0 : Math.max(product.stockQty, 0),
          withdrawn,
        });
        continue;
      }
      lines.push({
        productId: product.id,
        name: product.name,
        qty: item.qty,
        unitPriceCad: Number(product.priceCad),
      });
    }
    if (refused.length > 0) {
      throw new ConflictException({
        ...both(
          `Indisponible tel que demandé : ${refused
            .map((r) => (r.withdrawn ? `« ${r.name} » (retiré)` : `« ${r.name} » (${r.available} en stock)`))
            .join(', ')}`,
          `Not available as asked: ${refused
            .map((r) => (r.withdrawn ? `"${r.name}" (withdrawn)` : `"${r.name}" (${r.available} left)`))
            .join(', ')}`
        ),
        code: 'items_unavailable',
        details: { items: refused },
      });
    }

    const [availablePoints, rates, coupon, deliveryPricing] = await Promise.all([
      this.loyalty.balance(customerId),
      this.settings.loyaltyRates(),
      this.coupons.tryResolve(cart.couponCode, { vendorId: cart.vendorId }),
      this.settings.deliveryPricing(),
    ]);

    const vendorLocation = { lat: Number(vendor.lat), lng: Number(vendor.lng) };
    const deliveryLocation = { lat: Number(address.lat), lng: Number(address.lng) };
    // The road route, not the straight line: the fee is drawn on real
    // kilometres. Handed in when the order is written — the route its payment
    // was priced on (`write`).
    const route = opts.route ?? (await this.geo.routeBetween(vendorLocation, deliveryLocation));
    // The fee, by whichever of the two ways the back office has switched on,
    // and what the courier is paid for the run — the same amount when the
    // shopper pays the courier's fare. Both as they stood when the order was
    // paid for, once it has been: prices may have moved since.
    const delivery = priceDelivery(route, deliveryPricing);
    const deliveryFeeCad = opts.paid?.feeCad ?? delivery.feeCad;
    const courierFareCad = opts.paid?.courierFareCad ?? delivery.courierFareCad;
    const priced = priceOrder({
      items: lines,
      vendorLocation,
      deliveryLocation,
      deliveryRoute: route,
      requestedPoints: cart.redeemPoints,
      availablePoints,
      coupon,
      rates,
      deliveryFeeCad,
    });

    return { priced, vendor, address, route, courierFareCad };
  }

  /**
   * The delivery alone, as `quote` prices it: the road route from the shop to
   * one of the shopper's own addresses, and its fee. No items and no opening
   * hours — the cart shows the fee before anything is checked, and an item
   * gone from the shelf must not hide what delivery costs.
   */
  async deliveryQuoteFor(customerId: string, input: { vendorId: string; addressId: string }) {
    const [vendor, address] = await Promise.all([
      unwrap<{ lat: number | string; lng: number | string } | null>(
        this.db.from('vendors').select('lat:address_lat, lng:address_lng').eq('id', input.vendorId).maybeSingle()
      ),
      unwrap<{ lat: number | string; lng: number | string } | null>(
        this.db.from('addresses').select('lat, lng').eq('id', input.addressId).eq('profile_id', customerId).maybeSingle()
      ),
    ]);
    if (!vendor) throw new NotFoundException(both('Boutique introuvable', 'Vendor not found'));
    // As in `quote`: an address that is not yours is not confirmed to exist.
    if (!address) throw new NotFoundException(both('Adresse introuvable', 'Address not found'));
    const [route, pricing] = await Promise.all([
      this.geo.routeBetween({ lat: Number(vendor.lat), lng: Number(vendor.lng) }, { lat: Number(address.lat), lng: Number(address.lng) }),
      this.settings.deliveryPricing(),
    ]);
    return {
      deliveryFeeCad: priceDelivery(route, pricing).feeCad,
      distanceKm: route.distanceKm,
      durationMin: route.durationMin,
      estimated: route.source === 'estimate',
    };
  }

  /** What the checkout screen shows before the payment sheet opens. */
  async quoteFor(customerId: string, cart: CartInput): Promise<PricedOrder> {
    const { priced } = await this.quote(customerId, cart, { requireOpen: true });
    return priced;
  }

  /**
   * Create the PaymentIntent for a cart, priced server-side.
   *
   * No order row is written here on purpose: an intent may be abandoned or may
   * fail, and a row written now would be an order nobody paid for, sitting in
   * the merchant's queue.
   */
  async createPaymentIntent(customerId: string, cart: CartInput) {
    // A blocked account keeps a valid access token for up to an hour after the
    // ban; this is the step that takes money, so it asks Auth directly.
    const { data: account } = await this.db.auth.admin.getUserById(customerId);
    if (isBanned(account.user?.banned_until)) {
      throw new ForbiddenException(both(
        'Ce compte a été bloqué. Contactez le support Sougouba.',
        'This account has been blocked. Contact Sougouba support.'
      ));
    }

    // The last check before money moves: a closed shop is refused here.
    const { priced, route, courierFareCad } = await this.quote(customerId, cart, { requireOpen: true });

    // The whole payment comes to Sougouba. It used to be split with the shop
    // here, at the moment of payment, whenever the shop had a Stripe account —
    // which paid a shop for an order it might yet refuse, and could not pay it
    // more than the shopper was charged (it is owed more whenever loyalty
    // points were used). The shop is now paid by transfer once the order is
    // delivered: its share is written down when the order is placed
    // (`recordCommission`) and sent by the weekly run
    // (`billing/merchant-payouts.service.ts`).
    const intent = await this.payments.createIntent({
      amountCents: toStripeAmount(priced.totalCad),
      customerId,
      vendorId: cart.vendorId,
      route,
      deliveryFeeCad: priced.deliveryFeeCad,
      courierFareCad,
    });

    return { ...intent, quote: priced };
  }

  // ── placing an order ──────────────────────────────────────────────────────

  /**
   * Write the order — after Stripe confirms the money moved.
   *
   * The cart is priced **again** here rather than trusting the quote the client
   * was shown: a price could have changed, or stock run out, between the intent
   * and this call. If the re-price no longer matches what was paid,
   * `assertPaidBy` refuses, and refusing is right — dispatching food against a
   * payment for a different amount is the failure worth preventing.
   */
  async place(customerId: string, input: PlaceOrderInput) {
    const existing = await unwrap<{ id: string } | null>(
      this.db.from('orders').select('id').eq('stripe_payment_intent_id', input.paymentIntentId).maybeSingle()
    );
    // A retry, a double-tap or a flaky network can deliver this twice. Return
    // the order that already exists instead of creating a second one against
    // one payment — and check before calling Stripe, so a retry is cheap.
    if (existing) return this.byId(customerId, existing.id, 'customer');

    try {
      return await this.write(customerId, input);
    } catch (error) {
      // The shopper paid before this was called. If no order came of it, the
      // money goes back — unless a concurrent retry of this same checkout did
      // write the order, in which case this failure is only the loser of that
      // race and the payment is spent correctly.
      const written = await unwrap<{ id: string } | null>(
        this.db.from('orders').select('id').eq('stripe_payment_intent_id', input.paymentIntentId).maybeSingle()
      ).catch(() => null);
      if (!written) await this.payments.refundUnplacedOrder(input.paymentIntentId, customerId);
      throw error;
    }
  }

  private async write(customerId: string, input: PlaceOrderInput) {
    // Already paid: opening hours are not re-checked — see `quote`. Priced on
    // the route, at the delivery fee and with the courier's fare the payment
    // was priced on, so a band, a rate or the way of pricing changed in the
    // back office meanwhile cannot make the two differ.
    const paidRoute = await this.payments.deliveryRouteOf(input.paymentIntentId);
    const { priced, address, courierFareCad } = await this.quote(customerId, input, {
      requireOpen: false,
      route: paidRoute ?? undefined,
      paid: { feeCad: paidRoute?.feeCad, courierFareCad: paidRoute?.courierFareCad },
    });

    const payment = await this.payments.assertPaidBy(input.paymentIntentId, {
      amountCents: toStripeAmount(priced.totalCad),
      customerId,
    });

    const profile = await unwrap<{ fullName: string | null } | null>(
      this.db.from('profiles').select('fullName:full_name').eq('id', customerId).maybeSingle()
    );

    // All six writes — the order, its lines, the first history row, the guarded
    // stock decrements, the points debit and the coupon claim — land together
    // or not at all, inside `order_place` (migration `rpc_order_place`).
    //
    // The last two used to be handed the transaction itself
    // (`loyalty.debitForRedemption(tx, …)`, `coupons.redeem(tx, …)`). There is
    // no handle to pass over PostgREST, so they moved into the function rather
    // than becoming separate requests: a shopper must never lose points, or
    // burn a limited coupon, on an order that then rolls back.
    //
    // Pricing deliberately stays out of SQL — `priceOrder` remains the single
    // authority on what an order is worth and hands the result in, so the tax
    // and delivery formulas have no second copy to drift from.
    const delivery = {
      unit: input.delivery?.unit !== undefined ? input.delivery.unit : address.unit,
      doorCode: input.delivery?.doorCode !== undefined ? input.delivery.doorCode : address.doorCode,
      deliveryNotes: input.delivery?.deliveryNotes !== undefined ? input.delivery.deliveryNotes : address.deliveryNotes,
      dropoff: input.delivery?.dropoff ?? address.dropoff,
    };

    const orderId = await unwrapRpc<string>(
      this.db.rpc('order_place', {
        p_customer_id: customerId,
        // Snapshot: an order must not change if the account's name later does.
        //
        // Cast because the generated RPC types model every argument as
        // non-null. `orders.customer_name` is nullable and the SQL parameter
        // takes null happily — an account with no name on it is a real state,
        // not a missing value to invent one for.
        p_customer_name: (profile?.fullName ?? null) as string,
        p_vendor_id: input.vendorId,
        p_subtotal_cad: priced.subtotalCad,
        p_gst_cad: priced.gstCad,
        p_qst_cad: priced.qstCad,
        p_delivery_fee_cad: priced.deliveryFeeCad,
        p_total_cad: priced.totalCad,
        // The delivery address is copied, not referenced: editing or deleting
        // a saved address must not rewrite where a past order went.
        p_addr_label: address.label,
        p_addr_street: address.street,
        p_addr_city: address.city,
        p_addr_postal_code: address.postalCode,
        p_addr_lat: address.lat,
        p_addr_lng: address.lng,
        // How to reach the door: what the shopper confirmed at checkout, the
        // saved address's details for anything they did not touch.
        p_delivery_unit: (delivery.unit ?? null) as string,
        p_delivery_door_code: (delivery.doorCode ?? null) as string,
        p_delivery_notes: (delivery.deliveryNotes ?? null) as string,
        p_delivery_dropoff: delivery.dropoff,
        // Name and price snapshot: the catalogue is mutable, an order is not.
        p_items: priced.items.map((line) => ({
          productId: line.productId,
          name: line.name,
          qty: line.qty,
          unitPriceCad: line.unitPriceCad,
        })),
        p_payment_intent_id: input.paymentIntentId,
        p_points_redeemed: priced.pointsRedeemed > 0 ? priced.pointsRedeemed : undefined,
        p_points_discount_cad: priced.pointsRedeemed > 0 ? priced.pointsDiscountCad : undefined,
        p_coupon_code: priced.couponCode ?? undefined,
        p_coupon_discount_cad: priced.couponCode ? priced.couponDiscountCad : undefined,
      }),
      (error) => {
        if (error.code === SOLD_OUT) {
          // The whole order rolled back after the shopper was charged; `place`
          // refunds it on the way out.
          throw new ConflictException(soldOutWhilePaying(error.message));
        }
        if (error.code === COUPON_EXHAUSTED) {
          throw new BadRequestException(both('Ce code promo a atteint sa limite', 'This promo code has reached its limit'));
        }
        if (error.code === COUPON_ALREADY_USED) {
          throw new BadRequestException(
            both('Ce code promo a déjà été utilisé sur cette commande', 'This promo code has already been used on this order')
          );
        }
        throw unexpectedDbError(error);
      }
    );

    // The shop hears about it while the receipt is being read back — in
    // parallel, never in sequence, and a failed push fails nothing. The
    // shopper's emailed receipt starts here too; `ReceiptsService` makes sure a
    // slow mail server is never what this response waits on.
    const [order] = await Promise.all([
      this.byId(customerId, orderId, 'customer'),
      this.notify.orderPlaced(orderId),
      this.rememberDelivery(customerId, input),
      this.receipts.orderPlaced(orderId),
      this.recordCommission(orderId, input.vendorId, priced, payment),
      this.recordRoute(orderId, priced, courierFareCad),
    ]);
    return order;
  }

  /**
   * The road kilometres and minutes the order was priced on, and the courier's
   * fare for them, kept on it: the courier is offered and paid that fare
   * (`DispatchService`, `DeliveryService`) — whatever the rates become
   * afterwards, and the very amount the shopper paid when the fee is the
   * courier's fare — and the receipt and the back office can say how far it
   * went. A failure is logged, not thrown — the order is placed and paid;
   * dispatch then falls back to the straight line and today's rates.
   */
  private async recordRoute(orderId: string, priced: PricedOrder, courierFareCad: number): Promise<void> {
    const { error } = await this.db
      .from('orders')
      .update({
        delivery_distance_km: priced.distanceKm,
        delivery_duration_min: priced.durationMin,
        courier_fare_cad: courierFareCad,
      })
      .eq('id', orderId);
    if (error) this.logger.warn(`Route of order ${orderId} not recorded: ${error.message}`);
  }

  /**
   * What Sougouba keeps on this order and what the shop is owed for it,
   * written down while the order's figures are in hand — the weekly payout and
   * the shop's monthly statement are both drawn from these.
   *
   * The commission is the rate on the goods (`splitOrder` is the rule). The
   * shop's share goes to `order_settlements`; nothing has been sent to the
   * shop at this point, and nothing is until the order is delivered.
   *
   * `payment.split` is only true for a payment made while the old behaviour
   * was live — one routed to the shop's Stripe account at checkout. None was
   * ever made (no shop had an account), but an intent created before a deploy
   * and paid after it would be, so it is still read rather than assumed.
   *
   * Best effort, after the order exists: the order is paid and placed whether
   * or not this lands. A missing commission falls back to the current rate on
   * a statement, and a missing share is filled in by the payout run.
   */
  private async recordCommission(
    orderId: string,
    vendorId: string,
    priced: PricedOrder,
    payment: { split: boolean; applicationFeeCents: number }
  ): Promise<void> {
    try {
      const { commissionRate } = await this.settings.all();
      const commissionCad = payment.split ? payment.applicationFeeCents / 100 : roundCad(priced.subtotalCad * commissionRate);
      const { error } = await this.db
        .from('orders')
        .update({
          commission_rate: commissionRate,
          commission_cad: commissionCad,
          merchant_paid_cad: payment.split ? roundCad(priced.totalCad - commissionCad) : 0,
        })
        .eq('id', orderId);
      if (error) this.logger.warn(`Commission of order ${orderId} not recorded: ${error.message}`);

      // Already sent in full by Stripe: there is nothing left to owe.
      if (!payment.split) await this.settlements.record({ id: orderId, vendorId, ...priced }, commissionCad);
    } catch (error) {
      this.logger.warn(`Commission of order ${orderId} not recorded: ${String(error)}`);
    }
  }

  /**
   * What the shopper confirmed at checkout becomes the address's default for
   * next time — the door code does not change between orders. Best effort:
   * the order is already placed, and a failure here costs only the prefill.
   */
  private async rememberDelivery(customerId: string, input: PlaceOrderInput): Promise<void> {
    const d = input.delivery;
    if (!d) return;
    const columns = {
      ...(d.unit !== undefined && { unit: d.unit }),
      ...(d.doorCode !== undefined && { door_code: d.doorCode }),
      ...(d.deliveryNotes !== undefined && { delivery_notes: d.deliveryNotes }),
      ...(d.dropoff !== undefined && { dropoff: d.dropoff }),
    };
    if (Object.keys(columns).length === 0) return;
    const { error } = await this.db.from('addresses').update(columns).eq('id', input.addressId).eq('profile_id', customerId);
    if (error) this.logger.warn(`Delivery details not saved on address ${input.addressId}: ${error.message}`);
  }

  // ── reads ─────────────────────────────────────────────────────────────────

  /**
   * One order, visible to the three parties it concerns and nobody else.
   *
   * `scope` says which claim the caller is making, and each is checked against
   * the row rather than trusted: a customer sees their own, a merchant sees
   * orders placed with their shop. A 404 either way — an order id that exists
   * but isn't yours should not be distinguishable from one that doesn't.
   */
  async byId(userId: string, orderId: string, scope: 'customer' | 'merchant') {
    // The merchant claim was an `exists` subquery against `vendors.owner_id`.
    // PostgREST has no correlated subquery, so the shop is resolved first and
    // the order filtered on its id — the same rule, one extra round trip.
    let query = this.db.from('orders').select('*').eq('id', orderId);
    if (scope === 'customer') {
      query = query.eq('customer_id', userId);
    } else {
      const vendor = await this.vendorOwnedBy(userId);
      query = query.eq('vendor_id', vendor.id);
    }

    const raw = await unwrap<Record<string, unknown> | null>(query.maybeSingle());
    if (!raw) throw new NotFoundException(both('Commande introuvable', 'Order not found'));

    const [order] = await hydrateOrders(this.db, [raw], {
      revealPin: scope === 'customer',
      courierCard: true,
      review: scope,
      shopIssue: scope === 'merchant',
      shopShare: scope === 'merchant',
      // The dispute's thread and its photos: read when one order is opened,
      // by either side of it — never on a list, where nothing shows it.
      disputeThread: true,
    });
    // An order on the road: from when its customer may say it has not arrived
    // (migration 0087). The app shows the button from then, and not before.
    const delivery = (order as { delivery?: { pickedUpAt?: string | null; deliveredAt?: string | null; dropoffEtaMin?: number; notReceivedFrom?: string } | null })
      .delivery;
    if (scope === 'customer' && raw.status === 'out_for_delivery' && delivery?.pickedUpAt && !delivery.deliveredAt) {
      delivery.notReceivedFrom = notReceivedFrom(delivery.pickedUpAt, delivery.dropoffEtaMin, await notReceivedDelayMin(this.db)).toISOString();
    }
    return order;
  }

  /**
   * The latest GPS ping on one of the shopper's own orders. Ownership first, as
   * a 404 — a stranger's order id must not answer with a position.
   */
  async courierLocation(customerId: string, orderId: string) {
    const owned = await unwrap<{ id: string } | null>(
      this.db.from('orders').select('id').eq('id', orderId).eq('customer_id', customerId).maybeSingle()
    );
    if (!owned) throw new NotFoundException(both('Commande introuvable', 'Order not found'));
    const ping = await unwrap<{ lat: number; lng: number; heading: number | null; recordedAt: string } | null>(
      this.db
        .from('courier_locations')
        .select('lat, lng, heading, recordedAt:recorded_at')
        .eq('order_id', orderId)
        .order('recorded_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    );
    // Wrapped: a bare `null` goes out as an empty body, which is not JSON.
    return { location: ping ?? null };
  }

  async customerStats(customerId: string) {
    return unwrap<{ orderCount: number; spentCad: number }>(
      this.db.rpc('customer_order_stats', { p_customer_id: customerId })
    );
  }

  async listForCustomer(customerId: string, query: OrderQuery): Promise<Page<unknown>> {
    return this.list({ column: 'customer_id', value: customerId }, query);
  }

  /** Each chip of the merchant's orders tab: how many, and what they add up to. */
  async vendorOrderSummary(userId: string) {
    const vendor = await this.vendorOwnedBy(userId);
    return unwrap<Record<string, { count: number; amountCad: number }>>(
      this.db.rpc('vendor_order_summary', { p_vendor_id: vendor.id })
    );
  }

  /**
   * The shop reports a problem on one of its orders: a courier who is late or
   * behaved badly, a customer, money it contests (CDC addendum v1.1, §04 —
   * disputes « entre consommateurs, commerçants et livreurs »).
   *
   * Changes nothing else, like a courier's report: it is a message to the
   * platform, read in the back office, and the order goes on as it was. On any
   * of the shop's orders, at any stage — a refund is contested after delivery.
   *
   * One report per order: reopening would overwrite what the shop first said,
   * which is the part an administrator is reading. The unique violation is
   * what says so.
   */
  async reportShopIssue(userId: string, orderId: string, input: ReportShopIssueInput) {
    const vendor = await this.vendorOwnedBy(userId);
    const order = await unwrap<{ id: string } | null>(
      this.db.from('orders').select('id').eq('id', orderId).eq('vendor_id', vendor.id).maybeSingle()
    );
    // Another shop's order, or none: the same answer, so an id cannot be probed.
    if (!order) throw new NotFoundException(both('Commande introuvable', 'Order not found'));

    // The photos sent with it: this order's, and received (0083).
    const attachments = await assertShopIssueAttachments(this.db, orderId, input.attachments, this.logger);

    const { error } = await this.db
      .from('vendor_issues')
      // Named only when there are some: a database from before the photos does not have the column.
      .insert({ order_id: orderId, reason: input.reason, message: input.message, status: 'open', ...(attachments.length ? { attachments } : {}) })
      .select('order_id')
      .maybeSingle();
    if (error) {
      if (error.code === UNIQUE_VIOLATION) throw new ConflictException(both(
        'Un signalement existe déjà pour cette commande',
        'A report already exists for this order'
      ));
      throw unexpectedDbError(error);
    }

    this.logger.warn(`Shop ${vendor.id} reported "${input.reason}" on order ${orderId}`);
    // As the order will show it from now on: the platform's turn, and a thread of one message — with its photos.
    return readShopIssue(this.db, orderId, this.logger);
  }

  /**
   * Somewhere to put one photo of the shop's report on this order — sent with
   * the report itself, or with a message added to it. Asked before the report
   * exists, too: the photos go up first, then the report that names them.
   */
  async shopIssueUpload(userId: string, orderId: string, input: ShopIssueUploadInput) {
    const vendor = await this.vendorOwnedBy(userId);
    const order = await unwrap<{ id: string } | null>(
      this.db.from('orders').select('id').eq('id', orderId).eq('vendor_id', vendor.id).maybeSingle()
    );
    if (!order) throw new NotFoundException(both('Commande introuvable', 'Order not found'));
    return createShopIssueUpload(this.db, orderId, input);
  }

  /**
   * The shop adds to the report it made on this order — an answer to what the
   * back office asked, or something it forgot to say. While the report is open
   * only: a closed one is refused by the database, under its own lock
   * (`vendor_issue_post`). It is then the platform's turn again, which is what
   * puts the report back among those the back office counts.
   *
   * Answers with the report as the order shows it, thread included, so the
   * screen that sent the message has nothing to read again.
   */
  async replyToShopIssue(userId: string, orderId: string, input: ShopIssueMessageInput) {
    const vendor = await this.vendorOwnedBy(userId);
    const order = await unwrap<{ id: string } | null>(
      this.db.from('orders').select('id').eq('id', orderId).eq('vendor_id', vendor.id).maybeSingle()
    );
    // Another shop's order, or none: the same answer, so an id cannot be probed.
    if (!order) throw new NotFoundException(both('Commande introuvable', 'Order not found'));

    const attachments = await assertShopIssueAttachments(this.db, orderId, input.attachments, this.logger);
    await postShopIssueMessage(this.db, { orderId, author: 'shop', authorId: userId, body: input.body, attachments });
    return readShopIssue(this.db, orderId, this.logger);
  }

  /**
   * Whether the caller's order queue has moved — what a merchant's open screens
   * ask every few seconds instead of the list itself (see `orders-pulse.ts`).
   *
   * One read: the shop and its orders in progress together, three columns of
   * each. The filter is on the embedded orders, so a shop with nothing in
   * progress still comes back, with an empty queue.
   */
  async vendorOrdersPulse(userId: string): Promise<OrdersPulse> {
    const shop = await unwrap<{ id: string; orders: PulseRow[] } | null>(
      this.db
        .from('vendors')
        .select('id, orders(id, status, created_at)')
        .eq('owner_id', userId)
        .not('orders.status', 'in', '("delivered","cancelled")')
        .maybeSingle()
    );
    if (!shop) throw new NotFoundException(both('Ce compte n’a pas de boutique', 'This account has no shop'));
    return ordersPulse(shop.orders ?? []);
  }

  async listForVendorOwner(userId: string, query: OrderQuery): Promise<Page<unknown>> {
    const vendor = await this.vendorOwnedBy(userId);
    return this.list({ column: 'vendor_id', value: vendor.id }, query);
  }

  private async list(ownership: { column: 'customer_id' | 'vendor_id'; value: string }, query: OrderQuery): Promise<Page<unknown>> {
    // One request instead of two: `count: 'exact'` returns the total alongside
    // the page, so the separate `count(*)` query is gone.
    // `disputes` lists only orders that have one: an inner embed filters the parent rows.
    // Typed as plain `*`: the string union defeats supabase-js's select parser,
    // and the embed is stripped from every row below anyway.
    const columns = (query.view === 'disputes' ? '*, disputes!inner(order_id)' : '*') as '*';
    let q = this.db.from('orders').select(columns, { count: 'exact' }).eq(ownership.column, ownership.value);
    if (query.status) q = q.eq('status', query.status);
    if (query.activeOnly) q = q.not('status', 'in', '("delivered","cancelled")');
    if (query.view === 'active') q = q.not('status', 'in', '("delivered","cancelled")');
    if (query.view === 'delivered') q = q.eq('status', 'delivered');
    if (query.view === 'cancelled') q = q.eq('status', 'cancelled');
    if (query.search) {
      // `containsPattern` escapes `%` and `_`, so a search cannot match every order.
      q = UUID_RE.test(query.search)
        ? q.eq('id', query.search.toLowerCase())
        : q.or(orIlike(['customer_name'], containsPattern(query.search)));
    }

    // Newest first, matching every list in the app — except the merchant's
    // active queue, worked from the oldest. `id` breaks ties so a page boundary
    // can't repeat or drop a row when two share a timestamp.
    const ascending = query.view === 'active';
    const { data, count, error } = await q
      .order('created_at', { ascending })
      .order('id', { ascending })
      .range(query.offset, query.offset + query.limit - 1);
    if (error) throw unexpectedDbError(error);
    // The embed that filtered disputes is not part of an order.
    const rows = (data ?? []).map((row) => {
      const { disputes: _filter, ...order } = row as Record<string, unknown>;
      return order;
    });

    return {
      items: await hydrateOrders(this.db, rows, {
        revealPin: ownership.column === 'customer_id',
        courierCard: true,
        review: ownership.column === 'customer_id' ? 'customer' : 'merchant',
        // The shop's figures add these up — Analytique's payout card among them.
        shopShare: ownership.column === 'vendor_id',
        // No `shopIssue` here: the queue does not show it, and it is read when
        // the shop opens one order (`byId`) — one query less on every list read.
      }),
      total: count ?? 0,
      limit: query.limit,
      offset: query.offset,
    };
  }

  // ── status ────────────────────────────────────────────────────────────────

  /**
   * Advance or cancel an order, as the merchant.
   *
   * The courier's two steps are *not* reachable here even though
   * `STATUS_ACTOR` grants them to a courier: `ready → out_for_delivery` and
   * `out_for_delivery → delivered` each also write a pickup time, a proof of
   * delivery and a courier payout, so they belong to Phase 5's endpoints. This
   * one refuses them rather than offering a second, evidence-free route to
   * `delivered`.
   */
  async advanceAsMerchant(userId: string, orderId: string, to: OrderStatus) {
    const actor: StatusActor = 'merchant';

    const vendor = await this.vendorOwnedBy(userId);

    const order = await unwrap<{ id: string; status: OrderStatus } | null>(
      this.db.from('orders').select('id, status').eq('id', orderId).eq('vendor_id', vendor.id).maybeSingle()
    );
    if (!order) throw new NotFoundException(both('Commande introuvable', 'Order not found'));

    assertTransition(order.status, to, actor);

    // Cancelling is not a step along the way: it also gives the shopper their
    // money back, returns the stock and tells them. It used to be a bare status
    // change here, which left a cancelled order paid for.
    if (to === 'cancelled') {
      await this.cancellation.byMerchant(userId, vendor.id, orderId);
      return this.byId(userId, orderId, 'merchant');
    }

    // The move and its history row land together, and the status is re-checked
    // inside the write — two dashboard taps a moment apart would otherwise both
    // pass `assertTransition` against the same stale value and append two
    // history rows for one move. See migration `rpc_order_advance_status`.
    await unwrapRpc<void>(
      this.db.rpc('order_advance_status', { p_order_id: orderId, p_from: order.status, p_to: to }),
      (error) => {
        if (error.code === STATUS_MOVED) throw new ConflictException(STATUS_MOVED_MEANWHILE);
        throw unexpectedDbError(error);
      }
    );

    const [view] = await Promise.all([this.byId(userId, orderId, 'merchant'), this.notify.orderStatusChanged(orderId, to)]);
    return view;
  }

  /**
   * The shopper cancels their own order, with a reason — only while the shop
   * has not answered it. Refunded in full; see `OrderCancellationService`.
   */
  async cancelAsCustomer(customerId: string, orderId: string, input: CancelOrderInput) {
    await this.cancellation.byCustomer(customerId, orderId, input);
    return this.byId(customerId, orderId, 'customer');
  }

  // ── disputes ──────────────────────────────────────────────────────────────

  /**
   * The shopper reports a problem (CDC addendum v1.1, §04), with photos if they
   * have some.
   *
   * Only on an order that actually arrived: a dispute is about what was in the
   * bag, and there is no bag yet on an order still being prepared — that is a
   * cancellation question, which the merchant owns.
   */
  async openDispute(customerId: string, orderId: string, input: OpenDisputeInput) {
    await this.disputableOrder(customerId, orderId);
    const attachments = await assertDisputeAttachments(this.db, orderId, input.attachments, this.logger);

    // The dispute and the first message of its thread, together
    // (`dispute_open`). Reopening would overwrite what the shopper originally
    // said, which is the one part of a dispute nobody should be able to
    // rewrite: the primary key refuses it, and a conflict is the honest answer.
    await unwrapRpc<unknown>(
      this.db.rpc('dispute_open', {
        p_order_id: orderId,
        p_customer_id: customerId,
        p_reason: input.reason,
        p_message: input.message,
        p_attachments: attachments,
      }),
      (error) => {
        if (error.code === UNIQUE_VIOLATION) throw new ConflictException(both(
          'Un litige est déjà ouvert sur cette commande',
          'A dispute is already open on this order'
        ));
        throw unexpectedDbError(error);
      }
    );

    const [view] = await Promise.all([this.byId(customerId, orderId, 'customer'), this.notify.disputeOpened(orderId)]);
    return view;
  }

  /** Somewhere to put one photo for the shopper's dispute on this order — before opening it, or after. */
  async disputeUploadAsCustomer(customerId: string, orderId: string, input: DisputeUploadInput) {
    await this.disputableOrder(customerId, orderId);
    return createDisputeUpload(this.db, orderId, input);
  }

  /**
   * The shopper adds to their dispute: an answer to the shop, or to a question
   * from the platform. Nothing once it is decided.
   */
  async addToDisputeAsCustomer(customerId: string, orderId: string, input: DisputeMessageInput) {
    await this.disputableOrder(customerId, orderId);
    const attachments = await assertDisputeAttachments(this.db, orderId, input.attachments, this.logger);
    await this.postDisputeMessage(orderId, 'customer', customerId, input.message, attachments);

    const [view] = await Promise.all([
      this.byId(customerId, orderId, 'customer'),
      this.notify.disputeMessage(orderId, 'customer'),
    ]);
    return view;
  }

  /**
   * The shop's message in a dispute's thread — its answer the first time, one
   * more message after that. Settling the dispute is the back office's call,
   * not the shop's.
   */
  async replyToDispute(userId: string, orderId: string, input: ReplyDisputeInput) {
    await this.shopOrder(userId, orderId);
    const attachments = await assertDisputeAttachments(this.db, orderId, input.attachments, this.logger);
    await this.postDisputeMessage(orderId, 'merchant', userId, input.message, attachments);

    const [view] = await Promise.all([
      this.byId(userId, orderId, 'merchant'),
      this.notify.disputeMessage(orderId, 'merchant'),
    ]);
    return view;
  }

  /** Somewhere to put one photo for the shop's answer in this order's dispute. */
  async disputeUploadAsMerchant(userId: string, orderId: string, input: DisputeUploadInput) {
    await this.shopOrder(userId, orderId);
    const dispute = await unwrap<{ orderId: string } | null>(
      this.db.from('disputes').select('orderId:order_id').eq('order_id', orderId).maybeSingle()
    );
    // A shop has nothing to attach a photo to until a shopper has complained.
    if (!dispute) throw new NotFoundException(both('Aucun litige sur cette commande', 'No dispute on this order'));
    return createDisputeUpload(this.db, orderId, input);
  }

  /** One of the caller's own delivered orders: the only kind a shopper disputes. */
  private async disputableOrder(customerId: string, orderId: string): Promise<void> {
    const order = await unwrap<{ id: string; status: OrderStatus } | null>(
      this.db.from('orders').select('id, status').eq('id', orderId).eq('customer_id', customerId).maybeSingle()
    );
    if (!order) throw new NotFoundException(both('Commande introuvable', 'Order not found'));
    if (order.status !== 'delivered') {
      throw new BadRequestException(both(
        'Un litige ne peut être ouvert que sur une commande livrée',
        'A dispute can only be opened on a delivered order'
      ));
    }
  }

  /** One of the caller's shop's orders — another shop's answers exactly like one that does not exist. */
  private async shopOrder(userId: string, orderId: string): Promise<void> {
    const vendor = await this.vendorOwnedBy(userId);
    const order = await unwrap<{ id: string } | null>(
      this.db.from('orders').select('id').eq('id', orderId).eq('vendor_id', vendor.id).maybeSingle()
    );
    if (!order) throw new NotFoundException(both('Commande introuvable', 'Order not found'));
  }

  /** One more message in a thread (`dispute_post_message`), with its refusals said in words. */
  private async postDisputeMessage(
    orderId: string,
    author: 'customer' | 'merchant',
    authorId: string,
    body: string,
    attachments: string[]
  ): Promise<void> {
    await unwrapRpc<unknown>(
      this.db.rpc('dispute_post_message', {
        p_order_id: orderId,
        p_author: author,
        p_author_id: authorId,
        p_body: body,
        p_attachments: attachments,
      }),
      (error) => {
        if (error.code === NOT_FOUND) throw new NotFoundException(both('Aucun litige ouvert sur cette commande', 'No open dispute on this order'));
        // Decided: what is said after the decision would be read by nobody.
        if (error.code === DISPUTE_CLOSED) throw new ConflictException(both('Ce litige est clos.', 'This dispute is closed.'));
        if (error.code === DISPUTE_FULL) {
          throw new ConflictException(both(
            'Ce litige a atteint son nombre maximal de messages. Écrivez au soutien.',
            'This dispute has reached its maximum number of messages. Write to support.'
          ));
        }
        throw unexpectedDbError(error);
      }
    );
  }

  // ── reviews ───────────────────────────────────────────────────────────────

  /**
   * The shopper rates a delivered order: the shop always, the courier if they
   * choose to. Once per order, and not editable — a mark a shopper can revise
   * after the shop has answered a dispute is a bargaining chip, not a review.
   *
   * Every rule lives in `order_review_submit` (`drizzle/0036_order_reviews.sql`)
   * because the insert and the two refreshed averages have to be one
   * transaction, and the function is the only place this API has one.
   */
  async submitReview(customerId: string, orderId: string, input: SubmitReviewInput) {
    await unwrapRpc<void>(
      this.db.rpc('order_review_submit', {
        p_customer_id: customerId,
        p_order_id: orderId,
        p_vendor_rating: input.vendorRating,
        p_courier_rating: input.courierRating,
        p_comment: input.comment || undefined,
      }),
      (error) => {
        if (error.code === NOT_FOUND) throw new NotFoundException(both('Commande introuvable', 'Order not found'));
        if (error.code === NOT_DELIVERED) {
          throw new BadRequestException(both('Vous pourrez noter cette commande une fois livrée.', 'You can rate this order once it is delivered.'));
        }
        if (error.code === UNIQUE_VIOLATION) throw new ConflictException(both(
          'Vous avez déjà noté cette commande.',
          'You have already rated this order.'
        ));
        throw unexpectedDbError(error);
      }
    );
    return this.byId(customerId, orderId, 'customer');
  }

  /** Exposed for Phase 5/6 to reuse the same visibility rule. */
  isActive(status: OrderStatus): boolean {
    return isActiveStatus(status);
  }

  /**
   * The signed-in merchant's shop.
   *
   * Was an inline `select … where owner_id = …` at four call sites; PostgREST
   * cannot express the `exists` correlation those sites used to rely on, so
   * the lookup is now explicit and shared rather than copied four times.
   */
  private async vendorOwnedBy(userId: string): Promise<{ id: string }> {
    const vendor = await unwrap<{ id: string } | null>(
      this.db.from('vendors').select('id').eq('owner_id', userId).maybeSingle()
    );
    if (!vendor) throw new NotFoundException(both('Ce compte n’a pas de boutique', 'This account has no shop'));
    return vendor;
  }
}

// ── the refusals `order_place` and `order_advance_status` raise ──────────────
// Custom SQLSTATEs, so each maps to the status it always had rather than to a
// blanket 500. See the two `rpc_order_*` migrations.
/**
 * `order_place` names the product that ran out — `"Riz jasmin" sold out while
 * you were paying…` — and that name is the one part of its message worth
 * keeping. The sentence itself is said here, in both languages.
 */
function soldOutWhilePaying(raised: string): Bilingual {
  const name = /^"(.+)" sold out/.exec(raised)?.[1];
  return name
    ? both(
        `« ${name} » vient d’être épuisé pendant votre paiement — cette commande ne vous est pas facturée`,
        `"${name}" sold out while you were paying — you have not been charged for an order`
      )
    : both(
        'Un produit vient d’être épuisé pendant votre paiement — cette commande ne vous est pas facturée',
        'A product sold out while you were paying — you have not been charged for an order'
      );
}

const SOLD_OUT = 'SGB01';
const COUPON_EXHAUSTED = 'SGB02';
const COUPON_ALREADY_USED = 'SGB03';
const STATUS_MOVED = 'SGB04';
// `order_review_submit` (`drizzle/0036_order_reviews.sql`).
const NOT_FOUND = 'SGB05';
const NOT_DELIVERED = 'SGB09';
/** Postgres's own — https://www.postgresql.org/docs/current/errcodes-appendix.html */
const UNIQUE_VIOLATION = '23505';

/**
 * ⚠️ Never let `error.message` reach the client: PostgREST echoes constraint
 * names, columns and sometimes offending values. The detail goes to the log.
 */
function unexpectedDbError(error: PostgrestError): Error {
  console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
  return new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
}

type VendorRow = { id: string; name: string; status: string; lat: number; lng: number; isOpen: boolean };
type AddressRow = {
  label: string;
  street: string;
  city: string;
  postalCode: string;
  lat: number;
  lng: number;
  unit: string | null;
  doorCode: string | null;
  deliveryNotes: string | null;
  dropoff: 'hand' | 'door';
};
type ProductRow = {
  id: string;
  vendorId: string;
  name: string;
  priceCad: string;
  stockQty: number;
  isAvailable: boolean;
  hiddenAt: string | null;
};
