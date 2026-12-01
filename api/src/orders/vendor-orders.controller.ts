import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import {
  reportShopIssueSchema,
  shopIssueMessageSchema,
  shopIssueUploadSchema,
  type ReportShopIssueInput,
  type ShopIssueMessageInput,
  type ShopIssueUploadInput,
} from '../admin/dto/admin.dto.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { disputeUploadSchema, type DisputeUploadInput } from './dispute-thread.js';
import {
  advanceStatusSchema,
  orderQuerySchema,
  replyDisputeSchema,
  type AdvanceStatusInput,
  type OrderQuery,
  type ReplyDisputeInput,
} from './dto/order.dto.js';
import { OrdersService } from './orders.service.js';

/**
 * The merchant's order queue — CDC addendum §04's "Espace commerçant".
 *
 * Scoped to the shop owned by the caller, with no `:vendorId` anywhere, for the
 * same reason `VendorMeController` has none: there is no id for a caller to
 * substitute.
 */
@ApiTags('merchant')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller('vendors/me/orders')
export class VendorOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  list(@CurrentUser() userId: string, @Query(new ZodValidationPipe(orderQuerySchema)) query: OrderQuery) {
    return this.orders.listForVendorOwner(userId, query);
  }

  /** Declared before `:id`, which would otherwise try to parse "summary" as a uuid. */
  @Get('summary')
  summary(@CurrentUser() userId: string) {
    return this.orders.vendorOrderSummary(userId);
  }

  /**
   * Whether the queue has moved since the caller last looked: one cheap read,
   * asked every few seconds by a merchant's open screens, which fetch the list
   * only when the answer changes. Before `:id`, for the reason above.
   */
  @Get('pulse')
  pulse(@CurrentUser() userId: string) {
    return this.orders.vendorOrdersPulse(userId);
  }

  @Get(':id')
  byId(@CurrentUser() userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.byId(userId, id, 'merchant');
  }

  /**
   * Accept, start preparing, mark ready — or cancel while the bag is still in
   * the shop. The courier's two steps are refused here; they belong to Phase
   * 5's endpoints, which also write the pickup time, the proof and the payout.
   */
  @Patch(':id/status')
  advance(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(advanceStatusSchema)) body: AdvanceStatusInput
  ) {
    return this.orders.advanceAsMerchant(userId, id, body.status);
  }

  /** The shop's message in the dispute's thread: its answer, then anything it adds. Up to three photos each. */
  @Post(':id/dispute/reply')
  replyToDispute(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(replyDisputeSchema)) body: ReplyDisputeInput
  ) {
    return this.orders.replyToDispute(userId, id, body);
  }

  /** A signed upload URL for one photo of the shop's answer — the path goes in the reply that follows. */
  @Post(':id/dispute/upload')
  disputeUpload(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(disputeUploadSchema)) body: DisputeUploadInput
  ) {
    return this.orders.disputeUploadAsMerchant(userId, id, body);
  }

  /**
   * The shop reports a problem on the order to the platform — a courier, the
   * customer, money it contests. One per order; read and closed in the back office.
   */
  @Post(':id/issue')
  reportIssue(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reportShopIssueSchema)) body: ReportShopIssueInput
  ) {
    return this.orders.reportShopIssue(userId, id, body);
  }

  /** A one-shot upload URL for one photo of the shop's report on the order — its first words, or a message after them. */
  @Post(':id/issue/upload')
  issueUpload(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(shopIssueUploadSchema)) body: ShopIssueUploadInput
  ) {
    return this.orders.shopIssueUpload(userId, id, body);
  }

  /** The shop adds a message to its report on the order, while the back office has not closed it. */
  @Post(':id/issue/messages')
  replyToIssue(
    @CurrentUser() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(shopIssueMessageSchema)) body: ShopIssueMessageInput
  ) {
    return this.orders.replyToShopIssue(userId, id, body);
  }
}
