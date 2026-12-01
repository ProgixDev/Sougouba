import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../auth/current-user.decorator.js';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard.js';
import { DispatchScheduler } from '../courier/dispatch.scheduler.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { disputeUploadSchema, type DisputeUploadInput } from './dispute-thread.js';
import {
  cancelOrderSchema,
  cartSchema,
  deliveryQuoteSchema,
  disputeMessageSchema,
  openDisputeSchema,
  orderQuerySchema,
  placeOrderSchema,
  submitReviewSchema,
  type CancelOrderInput,
  type CartInput,
  type DeliveryQuoteInput,
  type DisputeMessageInput,
  type OpenDisputeInput,
  type OrderQuery,
  type PlaceOrderInput,
  type SubmitReviewInput,
} from './dto/order.dto.js';
import { OrdersService } from './orders.service.js';
import { StalledOrdersService } from './stalled-orders.service.js';

/**
 * The shopper's side of checkout, in the order it happens:
 *
 *   POST /orders/quote           → what this basket costs, priced server-side
 *   POST /orders/payment-intent  → a Stripe intent for exactly that amount
 *   (the app confirms it in the payment sheet)
 *   POST /orders                 → the order, written only once Stripe agrees
 *
 * Three calls rather than one because the middle step belongs to Stripe's SDK
 * on the device — card details never touch this API, which is what keeps it out
 * of PCI scope.
 */
@ApiTags('orders')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    /** Only for `nudge` — a no-op unless this is a serverless deploy. */
    private readonly dispatcher: DispatchScheduler,
    private readonly stalled: StalledOrdersService
  ) {}

  /** Declared before `:id` — otherwise `quote` is matched as an order id and 400s on the uuid pipe. */
  @Post('quote')
  quote(@CurrentUser() userId: string, @Body(new ZodValidationPipe(cartSchema)) body: CartInput) {
    return this.orders.quoteFor(userId, body);
  }

  /**
   * What the delivery costs, on the road route — for the cart and the checkout
   * to show before anything is priced for real. Declared before `:id` too.
   */
  @Post('delivery-quote')
  deliveryQuote(@CurrentUser() userId: string, @Body(new ZodValidationPipe(deliveryQuoteSchema)) body: DeliveryQuoteInput) {
    return this.orders.deliveryQuoteFor(userId, body);
  }

  @Post('payment-intent')
  paymentIntent(@CurrentUser() userId: string, @Body(new ZodValidationPipe(cartSchema)) body: CartInput) {
    return this.orders.createPaymentIntent(userId, body);
  }

  @Post()
  async place(@CurrentUser() userId: string, @Body(new ZodValidationPipe(placeOrderSchema)) body: PlaceOrderInput) {
    const order = await this.orders.place(userId, body);
    // The order exists and is paid; a courier should hear about it now rather
    // than whenever the next tick happens to come round.
    await this.dispatcher.nudge();
    return order;
  }

  @Get()
  list(@CurrentUser() userId: string, @Query(new ZodValidationPipe(orderQuerySchema)) query: OrderQuery) {
    return this.orders.listForCustomer(userId, query);
  }

  /** Orders placed and money spent, over every order — the profile's two figures. Before `:id`. */
  @Get('stats')
  stats(@CurrentUser() userId: string) {
    return this.orders.customerStats(userId);
  }

  @Get(':id')
  byId(@CurrentUser() userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.byId(userId, id, 'customer');
  }

  /**
   * Where the courier carrying this order was last seen — the shopper's
   * tracking map. `null` when the courier's app has not pinged yet; the map
   * says so rather than inventing a position.
   */
  @Get(':id/courier-location')
  courierLocation(@CurrentUser() userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.courierLocation(userId, id);
  }

  /**
   * The shopper says an order in delivery has not arrived — once it is late.
   * The team is told at once and the courier is told the customer is waiting;
   * nothing is cancelled here, a person decides.
   */
  @Post(':id/not-received')
  @HttpCode(200)
  async notReceived(@CurrentUser() userId: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.stalled.reportNotReceived(userId, id);
    return this.orders.byId(userId, id, 'customer');
  }

  /**
   * The shopper cancels, while the shop has not accepted the order yet. A
   * reason is required; the payment is refunded in full.
   */
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(cancelOrderSchema)) body: CancelOrderInput
  ) {
    return this.orders.cancelAsCustomer(userId, id, body);
  }

  @Post(':id/dispute')
  openDispute(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(openDisputeSchema)) body: OpenDisputeInput
  ) {
    return this.orders.openDispute(userId, id, body);
  }

  /** A signed upload URL for one photo of the shopper's dispute — the path goes in the message that follows. */
  @Post(':id/dispute/upload')
  disputeUpload(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(disputeUploadSchema)) body: DisputeUploadInput
  ) {
    return this.orders.disputeUploadAsCustomer(userId, id, body);
  }

  /** The shopper adds a message, or photos, to their dispute's thread. */
  @Post(':id/dispute/messages')
  addToDispute(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(disputeMessageSchema)) body: DisputeMessageInput
  ) {
    return this.orders.addToDisputeAsCustomer(userId, id, body);
  }

  @Post(':id/review')
  submitReview(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(submitReviewSchema)) body: SubmitReviewInput
  ) {
    return this.orders.submitReview(userId, id, body);
  }
}
