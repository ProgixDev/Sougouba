import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { AdminGuard } from '../auth/admin.guard.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ConnectService } from '../billing/connect.service.js';
import { SubscriptionEnforcementService } from '../billing/subscription-enforcement.service.js';
import { SettingsService } from '../loyalty/settings.service.js';
import { AdminService } from './admin.service.js';
import { ApprovalsService } from './approvals.service.js';
import { CourierChangesService } from '../courier/courier-changes.service.js';
import { paginationSchema, type Pagination } from '../catalog/dto/query.dto.js';
import { AuditService } from './audit.service.js';
import { ANY_ADMIN, RequirePermission } from './permissions.js';
import {
  adminCouponQuerySchema,
  adminProductQuerySchema,
  adminReviewQuerySchema,
  adminRoleSchema,
  adminSearchQuerySchema,
  auditQuerySchema,
  cancelOrderAdminSchema,
  courierIssueQuerySchema,
  courierIssueReplySchema,
  createAdminSchema,
  createSpecialtySchema,
  disputeQuerySchema,
  moderateReviewSchema,
  orderListQuerySchema,
  overviewQuerySchema,
  refundOrderSchema,
  askDisputeSchema,
  resolveCourierIssueSchema,
  resolveShopIssueSchema,
  shopIssueMessageSchema,
  shopIssueUploadSchema,
  shopIssueQuerySchema,
  resolveDisputeSchema,
  courierChangeQuerySchema,
  reviewDecisionSchema,
  reviewQuerySchema,
  vendorReviewQuerySchema,
  setAdminRoleSchema,
  supportQuerySchema,
  supportReplySchema,
  updateSettingsSchema,
  updateSpecialtySchema,
  userQuerySchema,
  type AdminCouponQuery,
  type AdminProductQuery,
  type AdminReviewQuery,
  type AdminRoleInput,
  type AdminSearchQuery,
  type AuditQuery,
  type CancelOrderAdminInput,
  type CourierIssueQuery,
  type CourierIssueReplyInput,
  type CreateAdminInput,
  type CreateSpecialtyInput,
  type DisputeQuery,
  type ModerateReviewInput,
  type OrderListQuery,
  type OverviewQuery,
  type RefundOrderInput,
  type AskDisputeInput,
  type ResolveCourierIssueInput,
  type ResolveShopIssueInput,
  type ShopIssueMessageInput,
  type ShopIssueUploadInput,
  type ShopIssueQuery,
  type ResolveDisputeInput,
  type CourierChangeQuery,
  type ReviewDecisionInput,
  type ReviewQuery,
  type VendorReviewQuery,
  type SetAdminRoleInput,
  type SupportQuery,
  type SupportReplyInput,
  type UpdateSettingsInput,
  type UpdateSpecialtyInput,
  type UserQuery,
} from './dto/admin.dto.js';
import { RefundsService } from './refunds.service.js';
import { HandoverService } from '../courier/handover.service.js';
import { OrderCancellationService } from '../orders/order-cancellation.service.js';
import { ReceiptsService } from '../orders/receipts/receipts.service.js';
import { StalledOrdersService } from '../orders/stalled-orders.service.js';
import { SpecialtiesAdminService } from './specialties-admin.service.js';
import { SupportAdminService } from './support-admin.service.js';
import { ModerationService } from './moderation.service.js';
import { AdminAccountsService } from './admin-accounts.service.js';
import { both } from '../common/i18n/bilingual.js';
import { GeoService } from '../geo/geo.service.js';
import { WaitlistService } from '../waitlist/waitlist.service.js';
import { isProvinceCode, servedCitiesOf } from '../geo/provinces.js';

/**
 * A rejection or suspension without a stated reason is refused.
 *
 * Enforced here rather than in the schema because approve/reject/suspend share
 * one body shape and only the route knows which decision it is making — an
 * approval genuinely needs no explanation, the other two always do.
 */
function requireReason(body: ReviewDecisionInput): ReviewDecisionInput {
  if (!body.reason) throw new BadRequestException(both('Un motif est requis pour cette décision', 'A reason is required for this decision'));
  return body;
}

/** The settings a change of which moves shops: the subscription rule, the fee it rests on, and the payout-account rule. */
const SUBSCRIPTION_RULE_KEYS = [
  'subscriptionRequired',
  'subscriptionGraceDays',
  'monthlySubscriptionCad',
  'payoutAccountRequired',
] as const;

/**
 * The back office. **Guard order matters**: `SupabaseAuthGuard` proves who is
 * calling and sets `request.userId`, then `AdminGuard` reads it. Reversed, the
 * role check would run against nothing.
 *
 * Every route here reads or writes across accounts the caller does not own,
 * which is exactly why the role behind it cannot be self-assigned — see
 * `AdminGuard`.
 */
@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard, AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly refunds: RefundsService,
    private readonly approvals: ApprovalsService,
    private readonly courierChanges: CourierChangesService,
    private readonly platformSettings: SettingsService,
    private readonly audit: AuditService,
    private readonly specialtiesAdmin: SpecialtiesAdminService,
    private readonly supportAdmin: SupportAdminService,
    private readonly moderation: ModerationService,
    private readonly adminAccounts: AdminAccountsService,
    private readonly receipts: ReceiptsService,
    private readonly cancellation: OrderCancellationService,
    private readonly handover: HandoverService,
    private readonly stalledOrders: StalledOrdersService,
    private readonly subscriptionEnforcement: SubscriptionEnforcementService,
    private readonly connect: ConnectService,
    private readonly geo: GeoService,
    private readonly waitlist: WaitlistService
  ) {}

  @RequirePermission('dashboard.view')
  @Get('stats')
  stats() {
    return this.admin.stats();
  }

  /**
   * Declared alongside `GET stats` rather than nested under it: find-my-way
   * resolves the static segment `overview` before any parameter, so the two
   * cannot shadow each other regardless of declaration order.
   */
  @RequirePermission('dashboard.view')
  @Get('stats/overview')
  overview(@Query(new ZodValidationPipe(overviewQuerySchema)) query: OverviewQuery) {
    return this.admin.overview(query.range);
  }

  @RequirePermission('orders.view')
  @Get('orders')
  orders(@Query(new ZodValidationPipe(orderListQuerySchema)) query: OrderListQuery) {
    return this.admin.listOrders(query);
  }

  /**
   * Orders that are packed and that no courier has taken, oldest first, with
   * the two delays that decide what happens to them. What the orders page puts
   * at the top: these are the ones waiting on a person.
   *
   * A static segment, so it cannot be read as `orders/:id`.
   */
  @RequirePermission('orders.view')
  @Get('orders/waiting-for-courier')
  ordersWaitingForCourier() {
    return this.stalledOrders.list();
  }

  /**
   * Orders a shop never answered and that the timer left alone — older than a
   * day, or automatic cancellation is off. Listed beside the ones waiting for a
   * courier, for the same reason: they need a person.
   */
  @RequirePermission('orders.view')
  @Get('orders/awaiting-shop')
  ordersAwaitingShop() {
    return this.stalledOrders.listUnanswered();
  }

  /**
   * Runs a courier accepted and never came for, that the timer left alone — a
   * day or more overdue, a problem reported on them, or taking back is off.
   */
  @RequirePermission('orders.view')
  @Get('orders/late-pickups')
  ordersLatePickups() {
    return this.stalledOrders.listLatePickups();
  }

  /**
   * Deliveries in progress that are past their estimated arrival at the
   * customer by more than the delay after which the team is told. Nothing
   * cancels these: they are listed for someone to call the courier.
   */
  @RequirePermission('orders.view')
  @Get('orders/late-deliveries')
  ordersLateDeliveries() {
    return this.stalledOrders.listLateDeliveries();
  }

  @RequirePermission('orders.view')
  @Get('orders/:id')
  order(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.orderDetail(id);
  }

  /**
   * Declared before any `@Get(':param')` on this controller — find-my-way
   * prefers a static segment, but keeping the order explicit means a future
   * parameterised route cannot quietly shadow it.
   */
  @RequirePermission('dashboard.view')
  @Get('search')
  search(@Query(new ZodValidationPipe(adminSearchQuerySchema)) query: AdminSearchQuery) {
    return this.admin.search(query);
  }

  // ── disputes ──────────────────────────────────────────────────────────────

  @RequirePermission('disputes.view')
  @Get('disputes')
  disputes(@Query(new ZodValidationPipe(disputeQuerySchema)) query: DisputeQuery) {
    return this.admin.listDisputes(query);
  }

  @RequirePermission('disputes.view')
  @Get('disputes/:orderId')
  dispute(@Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.admin.disputeDetail(orderId);
  }

  @RequirePermission('disputes.resolve')
  @Patch('disputes/:orderId/resolve')
  resolveDispute(
    @CurrentUser() adminId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(resolveDisputeSchema)) body: ResolveDisputeInput
  ) {
    return this.admin.resolveDispute(adminId, orderId, body);
  }

  /** Ask the shopper or the shop a question before deciding. Behind the permission that decides. */
  @RequirePermission('disputes.resolve')
  @Post('disputes/:orderId/messages')
  askDisputeParty(
    @CurrentUser() adminId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(askDisputeSchema)) body: AskDisputeInput
  ) {
    return this.admin.askDisputeParty(adminId, orderId, body);
  }

  // ── courier issues ────────────────────────────────────────────────────────

  @RequirePermission('courier_issues.view')
  @Get('courier-issues')
  courierIssues(@Query(new ZodValidationPipe(courierIssueQuerySchema)) query: CourierIssueQuery) {
    return this.admin.listCourierIssues(query);
  }

  @RequirePermission('courier_issues.view')
  @Get('courier-issues/:orderId')
  courierIssue(@Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.admin.courierIssueDetail(orderId);
  }

  @RequirePermission('courier_issues.resolve')
  @Patch('courier-issues/:orderId/resolve')
  resolveCourierIssue(
    @CurrentUser() adminId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(resolveCourierIssueSchema)) body: ResolveCourierIssueInput
  ) {
    return this.admin.resolveCourierIssue(adminId, orderId, body);
  }

  /** A message to the courier on their incident, without closing it. Whoever may close an incident may write on it. */
  @RequirePermission('courier_issues.resolve')
  @Post('courier-issues/:orderId/messages')
  replyToCourierIssue(
    @CurrentUser() adminId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(courierIssueReplySchema)) body: CourierIssueReplyInput
  ) {
    return this.admin.replyToCourierIssue(adminId, orderId, body);
  }

  // ── shop issues ───────────────────────────────────────────────────────────
  //
  // Behind the same two permissions as the couriers' reports — « Voir les
  // incidents », « Résoudre un incident ». A problem reported on an order is
  // the same work whoever reported it, and a permission of its own would have
  // to be handed, role by role, to everyone who already does that work.

  @RequirePermission('courier_issues.view')
  @Get('shop-issues')
  shopIssues(@Query(new ZodValidationPipe(shopIssueQuerySchema)) query: ShopIssueQuery) {
    return this.admin.listShopIssues(query);
  }

  @RequirePermission('courier_issues.view')
  @Get('shop-issues/:orderId')
  shopIssue(@Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.admin.shopIssueDetail(orderId);
  }

  @RequirePermission('courier_issues.resolve')
  @Patch('shop-issues/:orderId/resolve')
  resolveShopIssue(
    @CurrentUser() adminId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(resolveShopIssueSchema)) body: ResolveShopIssueInput
  ) {
    return this.admin.resolveShopIssue(adminId, orderId, body);
  }

  /**
   * Where to put one photo the back office sends with a message on a report.
   *
   * A read, and a `GET`: it signs a one-shot upload URL and writes nothing. The
   * photo exists only once the bytes are sent, and counts only once a message
   * names it — and that message is what the audit trail records.
   */
  @RequirePermission('courier_issues.resolve')
  @Get('shop-issues/:orderId/upload-url')
  shopIssueUpload(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Query(new ZodValidationPipe(shopIssueUploadSchema)) query: ShopIssueUploadInput
  ) {
    return this.admin.shopIssueUpload(orderId, query);
  }

  /** A message to the shop on its report, without closing it. Whoever may close a report may write on it. */
  @RequirePermission('courier_issues.resolve')
  @Post('shop-issues/:orderId/messages')
  replyToShopIssue(
    @CurrentUser() adminId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(shopIssueMessageSchema)) body: ShopIssueMessageInput
  ) {
    return this.admin.replyToShopIssue(adminId, orderId, body);
  }

  // ── approval queues ───────────────────────────────────────────────────────

  @RequirePermission('vendors.view')
  @Get('vendors')
  vendors(@Query(new ZodValidationPipe(vendorReviewQuerySchema)) query: VendorReviewQuery) {
    return this.approvals.listVendors(query);
  }

  @RequirePermission('vendors.view')
  @Get('vendors/:id')
  vendor(@Param('id', ParseUUIDPipe) id: string) {
    return this.approvals.vendorDetail(id);
  }

  @RequirePermission('vendors.decide')
  @Post('vendors/:id/approve')
  approveVendor(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.approvals.decideVendor(adminId, id, 'approved', body);
  }

  @RequirePermission('vendors.decide')
  @Post('vendors/:id/reject')
  rejectVendor(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.approvals.decideVendor(adminId, id, 'rejected', requireReason(body));
  }

  @RequirePermission('vendors.decide')
  @Post('vendors/:id/suspend')
  suspendVendor(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.approvals.decideVendor(adminId, id, 'suspended', requireReason(body));
  }

  /**
   * Sends the file back to its merchant with what has to be fixed. Neither a
   * yes nor a no: the shop corrects it in the app and it returns to the queue.
   */
  @RequirePermission('vendors.decide')
  @Post('vendors/:id/request-changes')
  requestVendorChanges(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.approvals.decideVendor(adminId, id, 'changes_requested', requireReason(body));
  }

  @RequirePermission('couriers.view')
  @Get('couriers')
  couriers(@Query(new ZodValidationPipe(reviewQuerySchema)) query: ReviewQuery) {
    return this.approvals.listCouriers(query);
  }

  /**
   * One courier's file — with the change they asked to it, when one is
   * waiting: what the file says, what is asked, and the papers sent.
   */
  @RequirePermission('couriers.view')
  @Get('couriers/:id')
  async courier(@Param('id', ParseUUIDPipe) id: string) {
    const [file, changeRequest] = await Promise.all([this.approvals.courierDetail(id), this.courierChanges.pendingFor(id)]);
    return { ...file, changeRequest };
  }

  // ── changes to an approved file ───────────────────────────────────────────
  //
  // A courier asks from the app (name, vehicle, licence, insurance) and goes on
  // working on the file as it stands; these decide. Behind the permissions
  // that decide a file in the first place.

  @RequirePermission('couriers.view')
  @Get('courier-changes')
  courierChangeList(@Query(new ZodValidationPipe(courierChangeQuerySchema)) query: CourierChangeQuery) {
    return this.courierChanges.list(query);
  }

  /** Writes the request onto the file. A note is optional: an approval mostly speaks for itself. */
  @RequirePermission('couriers.decide')
  @Post('courier-changes/:id/approve')
  approveCourierChange(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.courierChanges.decide(adminId, id, true, body.reason);
  }

  /** Leaves the file as it is, and tells the courier why. */
  @RequirePermission('couriers.decide')
  @Post('courier-changes/:id/reject')
  rejectCourierChange(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.courierChanges.decide(adminId, id, false, requireReason(body).reason);
  }

  @RequirePermission('couriers.decide')
  @Post('couriers/:id/approve')
  approveCourier(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.approvals.decideCourier(adminId, id, 'approved', body);
  }

  @RequirePermission('couriers.decide')
  @Post('couriers/:id/reject')
  rejectCourier(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.approvals.decideCourier(adminId, id, 'rejected', requireReason(body));
  }

  @RequirePermission('couriers.decide')
  @Post('couriers/:id/suspend')
  suspendCourier(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.approvals.decideCourier(adminId, id, 'suspended', requireReason(body));
  }

  /** The courier's counterpart of `requestVendorChanges`. */
  @RequirePermission('couriers.decide')
  @Post('couriers/:id/request-changes')
  requestCourierChanges(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.approvals.decideCourier(adminId, id, 'changes_requested', requireReason(body));
  }

  @RequirePermission('users.view')
  @Get('users')
  users(@Query(new ZodValidationPipe(userQuerySchema)) query: UserQuery) {
    return this.approvals.listUsers(query);
  }

  @RequirePermission('users.view')
  @Get('users/:id')
  user(@Param('id', ParseUUIDPipe) id: string) {
    return this.approvals.userDetail(id);
  }

  /** Stop an account signing in or buying — a reason is required, and it is audited. */
  @RequirePermission('users.block')
  @Post('users/:id/block')
  blockUser(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.approvals.setUserBlocked(adminId, id, true, requireReason(body).reason);
  }

  @RequirePermission('users.block')
  @Post('users/:id/unblock')
  unblockUser(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.approvals.setUserBlocked(adminId, id, false, body.reason);
  }

  // ── support inbox ─────────────────────────────────────────────────────────

  /** Conversations customers handed to the team — waiting ones first, oldest activity on top. */
  @RequirePermission('support.view')
  @Get('support')
  supportInbox(@Query(new ZodValidationPipe(supportQuerySchema)) query: SupportQuery) {
    return this.supportAdmin.list(query);
  }

  @RequirePermission('support.view')
  @Get('support/:id')
  supportConversation(@Param('id', ParseUUIDPipe) id: string) {
    return this.supportAdmin.detail(id);
  }

  /** Answers in the customer's own thread, and pushes them. */
  @RequirePermission('support.reply')
  @Post('support/:id/reply')
  replySupport(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(supportReplySchema)) body: SupportReplyInput
  ) {
    return this.supportAdmin.reply(adminId, id, body.content);
  }

  @RequirePermission('support.reply')
  @Post('support/:id/resolve')
  resolveSupport(@CurrentUser() adminId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.supportAdmin.resolve(adminId, id);
  }

  // ── insights: the KPIs above each list ────────────────────────────────────
  //
  // One route per area rather than `/insights/:area`, so each carries the
  // permission of the section it summarises.

  @RequirePermission('vendors.view')
  @Get('insights/vendors')
  vendorInsights() {
    return this.admin.insights('vendors');
  }

  @RequirePermission('couriers.view')
  @Get('insights/couriers')
  courierInsights() {
    return this.admin.insights('couriers');
  }

  @RequirePermission('orders.view')
  @Get('insights/orders')
  orderInsights() {
    return this.admin.insights('orders');
  }

  @RequirePermission('users.view')
  @Get('insights/users')
  userInsights() {
    return this.admin.insights('users');
  }

  @RequirePermission('disputes.view')
  @Get('insights/disputes')
  disputeInsights() {
    return this.admin.insights('disputes');
  }

  @RequirePermission('courier_issues.view')
  @Get('insights/courier-issues')
  courierIssueInsights() {
    return this.admin.insights('courier_issues');
  }

  @RequirePermission('support.view')
  @Get('insights/support')
  supportInsights() {
    return this.admin.insights('support');
  }

  @RequirePermission('moderation.view')
  @Get('insights/moderation')
  moderationInsights() {
    return this.admin.insights('moderation');
  }

  // ── administrator accounts ────────────────────────────────────────────────

  /** Who is signed in, their role and permissions — what the dashboard draws itself from. */
  @RequirePermission(ANY_ADMIN)
  @Get('me')
  me(@CurrentUser() userId: string) {
    return this.adminAccounts.me(userId);
  }

  /**
   * Your own lines in the audit log — for any administrator, with or without
   * `audit.view`: what you did yourself is not someone else's record.
   */
  @RequirePermission(ANY_ADMIN)
  @Get('me/activity')
  myActivity(@CurrentUser() userId: string, @Query(new ZodValidationPipe(paginationSchema)) query: Pagination) {
    return this.audit.list({ ...query, actorId: userId });
  }

  @RequirePermission('admins.view')
  @Get('roles')
  roles() {
    return this.adminAccounts.listRoles();
  }

  /** The catalogue of permissions a custom role can hold. */
  @RequirePermission('admins.view')
  @Get('permissions')
  permissionCatalogue() {
    return this.adminAccounts.permissionCatalogue();
  }

  @RequirePermission('admins.manage')
  @Post('roles')
  createRole(@CurrentUser() actorId: string, @Body(new ZodValidationPipe(adminRoleSchema)) body: AdminRoleInput) {
    return this.adminAccounts.createRole(actorId, body);
  }

  /** Custom roles only — the five built-in ones cannot be changed. */
  @RequirePermission('admins.manage')
  @Patch('roles/:id')
  updateRole(
    @CurrentUser() actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(adminRoleSchema)) body: AdminRoleInput
  ) {
    return this.adminAccounts.updateRole(actorId, id, body);
  }

  /** Custom roles nobody holds. */
  @RequirePermission('admins.manage')
  @Delete('roles/:id')
  @HttpCode(204)
  deleteRole(@CurrentUser() actorId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.adminAccounts.deleteRole(actorId, id);
  }

  @RequirePermission('admins.view')
  @Get('admins')
  admins() {
    return this.adminAccounts.list();
  }

  /** A fresh account with a one-time password, returned once — see `AdminAccountsService`. */
  @RequirePermission('admins.manage')
  @Post('admins')
  createAdmin(@CurrentUser() actorId: string, @Body(new ZodValidationPipe(createAdminSchema)) body: CreateAdminInput) {
    return this.adminAccounts.create(actorId, body);
  }

  /** Moves an administrator to another role — refused if nobody could manage admins after. */
  @RequirePermission('admins.manage')
  @Patch('admins/:id/role')
  setAdminRole(
    @CurrentUser() actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(setAdminRoleSchema)) body: SetAdminRoleInput
  ) {
    return this.adminAccounts.setRole(actorId, id, body.roleId);
  }

  /** Never yourself, and never the last administrator who can manage admins. */
  @RequirePermission('admins.manage')
  @Post('admins/:id/revoke')
  @HttpCode(204)
  revokeAdmin(
    @CurrentUser() actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.adminAccounts.revoke(actorId, id, body.reason);
  }

  // ── moderation ────────────────────────────────────────────────────────────

  @RequirePermission('moderation.view')
  @Get('reviews')
  reviews(@Query(new ZodValidationPipe(adminReviewQuerySchema)) query: AdminReviewQuery) {
    return this.moderation.listReviews(query);
  }

  /** Hide/show the comment, remove/restore the review. Hiding or removing needs a reason. */
  @RequirePermission('moderation.act')
  @Post('reviews/:orderId/moderate')
  @HttpCode(204)
  moderateReview(
    @CurrentUser() adminId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(moderateReviewSchema)) body: ModerateReviewInput
  ) {
    return this.moderation.moderateReview(adminId, orderId, body);
  }

  @RequirePermission('moderation.view')
  @Get('coupons')
  coupons(@Query(new ZodValidationPipe(adminCouponQuerySchema)) query: AdminCouponQuery) {
    return this.moderation.listCoupons(query);
  }

  /** Ends a merchant's code now. A reason is required. */
  @RequirePermission('moderation.act')
  @Post('coupons/:id/deactivate')
  @HttpCode(204)
  deactivateCoupon(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.moderation.deactivateCoupon(adminId, id, requireReason(body).reason);
  }

  @RequirePermission('moderation.view')
  @Get('products')
  products(@Query(new ZodValidationPipe(adminProductQuerySchema)) query: AdminProductQuery) {
    return this.moderation.listProducts(query);
  }

  /** Out of every shopper read, checkout included; the merchant still sees it, marked. A reason is required. */
  @RequirePermission('moderation.act')
  @Post('products/:id/hide')
  @HttpCode(204)
  hideProduct(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.moderation.setProductHidden(adminId, id, true, requireReason(body).reason);
  }

  @RequirePermission('moderation.act')
  @Post('products/:id/unhide')
  @HttpCode(204)
  unhideProduct(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewDecisionSchema)) body: ReviewDecisionInput
  ) {
    return this.moderation.setProductHidden(adminId, id, false, body.reason);
  }

  // ── shop specialties ──────────────────────────────────────────────────────

  /** Every entry, retired ones included, with how many shops use each. */
  @RequirePermission('specialties.view')
  @Get('specialties')
  specialties() {
    return this.specialtiesAdmin.list();
  }

  @RequirePermission('specialties.manage')
  @Post('specialties')
  createSpecialty(
    @CurrentUser() adminId: string,
    @Body(new ZodValidationPipe(createSpecialtySchema)) body: CreateSpecialtyInput
  ) {
    return this.specialtiesAdmin.create(adminId, body);
  }

  /** Rename, reorder, retire or bring back — a rename reaches the shops that use it. */
  @RequirePermission('specialties.manage')
  @Patch('specialties/:id')
  updateSpecialty(
    @CurrentUser() adminId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateSpecialtySchema)) body: UpdateSpecialtyInput
  ) {
    return this.specialtiesAdmin.update(adminId, id, body);
  }

  // ── platform settings ─────────────────────────────────────────────────────

  @RequirePermission('settings.view')
  @Get('settings')
  settings() {
    return this.platformSettings.all();
  }

  /**
   * The editable version of what used to be constants in the mobile app's
   * `data/loyalty.ts` and `lib/monetization.ts` — including the genuine
   * "journée points doublés" toggle the brief asked for, which shipped as a
   * hardcoded `false` with a comment saying the button belonged to a back
   * office. This is that button.
   */
  @RequirePermission('settings.manage')
  @Patch('settings')
  async updateSettings(
    @CurrentUser() adminId: string,
    @Body(new ZodValidationPipe(updateSettingsSchema)) body: UpdateSettingsInput
  ) {
    const before = await this.platformSettings.all();
    // Only real cities, spelled as Mapbox spells them, go on a province's list (migration 0092).
    if (body.servedCities) {
      body.servedCities = await this.geo.officialCities(body.servedCities, servedCitiesOf(before.servedCities));
    }
    const updated = await this.platformSettings.update(adminId, body);
    // The rule on the subscription just changed, or the fee it rests on: every
    // shop is settled now, so the form's answer is true the moment it is saved
    // rather than an hour later. Compared, not assumed from the body: the
    // settings form resends every field it shows on each save.
    // A payout account has just become required. What is written down about
    // each shop's account may be old — nothing tells this server when Stripe
    // activates one — so Stripe is asked again before any shop is moved on it.
    if (!before.payoutAccountRequired && updated.payoutAccountRequired) {
      await this.connect.refreshVendorReadiness();
    }
    if (SUBSCRIPTION_RULE_KEYS.some((key) => before[key] !== updated[key])) {
      await this.subscriptionEnforcement.sweep();
    }
    // The subscription has just become required. The database gave every live
    // shop its free period in the same transaction; this tells them.
    if (!before.subscriptionRequired && updated.subscriptionRequired) {
      await this.subscriptionEnforcement.announce();
    }
    return updated;
  }

  /**
   * Where Sougouba actually is: under each province, the cities where shops
   * and couriers are registered. Shown in « Zone desservie » beside the
   * provinces ticked; nothing here decides what is accepted.
   */
  /**
   * The web site's « Me prévenir » list (migration 0093): who wants to be told
   * when the apps open. Email addresses, so behind the accounts permission.
   */
  @RequirePermission('users.view')
  @Get('waitlist')
  waitlistEntries() {
    return this.waitlist.list();
  }

  @RequirePermission('settings.view')
  @Get('settings/served-area')
  servedArea() {
    return this.platformSettings.servedArea();
  }

  /**
   * Real cities of a province whose name starts like `q`, from Mapbox: what
   * « Zone desservie » offers when a city is added to a province's list. Only
   * these can be saved (`updateSettings` checks again).
   */
  @RequirePermission('settings.manage')
  @Get('settings/cities')
  async searchCities(@Query('province') province: string, @Query('q') q: string) {
    if (!isProvinceCode(province)) throw new BadRequestException(both('Province inconnue', 'Unknown province'));
    return { cities: await this.geo.searchCities(province, String(q ?? '').slice(0, 80)) };
  }

  /**
   * What requiring the subscription would do today: how many shops are live,
   * and how many of them have no subscription in order. Read by the settings
   * form before it lets an administrator switch the rule on.
   */
  @RequirePermission('settings.view')
  @Get('settings/subscription-impact')
  async subscriptionImpact() {
    // The count of shops without a payout account is only as good as what is
    // written down: ask Stripe first, so the number shown is the number that
    // would go offline. A Stripe that cannot be reached leaves the old answers.
    await this.connect.refreshVendorReadiness().catch(() => undefined);
    return this.subscriptionEnforcement.impact();
  }

  // ── audit trail ───────────────────────────────────────────────────────────

  /**
   * Who did what, and when.
   *
   * Read-only by design and append-only in the database — there is no route to
   * amend or delete an entry, and a trigger refuses both even for the role the
   * API connects as. See `admin_audit_log` in `db/schema/admin.ts`.
   */
  @RequirePermission('audit.view')
  @Get('audit-log')
  auditLog(@Query(new ZodValidationPipe(auditQuerySchema)) query: AuditQuery) {
    return this.audit.list(query);
  }

  // ── money ─────────────────────────────────────────────────────────────────

  /**
   * A refund outside a dispute — an order the merchant could not fulfil, or the
   * sold-out-mid-checkout case `OrdersService.place` logs as REFUND REQUIRED.
   *
   * Note the orphan case that case can also produce — a payment that succeeded
   * with **no order row at all**, because the order transaction rolled back — is
   * not reachable from here, since there is nothing to address. Those are logged
   * with their PaymentIntent id and refunded from the Stripe dashboard; the
   * webhook's reconciliation warning is what surfaces them.
   */
  @RequirePermission('orders.refund')
  @Post('orders/:orderId/refund')
  refund(
    @CurrentUser() adminId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(refundOrderSchema)) body: RefundOrderInput
  ) {
    return this.refunds.refundOrder(adminId, orderId, body);
  }

  /**
   * Cancel an order that is still in flight — at any step before delivery,
   * courier on the road included. The shopper is refunded in full, any points
   * or coupon come back, and a courier carrying it is released. The stock comes
   * back too, unless a courier had already left with the goods — and then the
   * body may say the shop keeps its sale, and that the courier is at fault.
   * Audited as `order.cancel`, with the reason and those two decisions.
   *
   * Under `orders.refund`: cancelling *is* refunding, and a role trusted with
   * one is the role trusted with the other. A delivered order is refused here
   * and belongs to the route above.
   */
  @RequirePermission('orders.refund')
  @Post('orders/:orderId/cancel')
  @HttpCode(200)
  cancelOrder(
    @CurrentUser() adminId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(cancelOrderAdminSchema)) body: CancelOrderAdminInput
  ) {
    return this.cancellation.byAdmin(adminId, orderId, body.reason, { shopKeepsSale: body.shopKeepsSale, courierAtFault: body.courierAtFault });
  }

  /**
   * Send another courier for an order whose courier cannot go on — a
   * breakdown, an accident. The first run ends, paid for the distance done;
   * the order goes back to dispatch, to be collected where that courier is.
   * Audited as `order.handover`.
   *
   * Under `courier_issues.resolve`: it is the answer to a courier's problem,
   * and moves nobody's money but the courier's own pay. Cancelling instead is
   * the route above, and its permission.
   */
  @RequirePermission('courier_issues.resolve')
  @Post('orders/:orderId/handover')
  @HttpCode(200)
  handOver(@CurrentUser() adminId: string, @Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.handover.sendAnotherCourier(adminId, orderId);
  }

  // ── receipts ──────────────────────────────────────────────────────────────

  /**
   * A short-lived link to an order's receipt PDF — the same document the
   * shopper opens from the app. A link rather than the file because the browser
   * tab that shows a PDF cannot send this session's token; see
   * `orders/receipts/receipt-link.ts`.
   */
  @RequirePermission('orders.view')
  @Get('orders/:orderId/receipt-link')
  @Header('Cache-Control', 'no-store')
  receiptLink(@Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.receipts.linkForAdmin(orderId, 'fr');
  }

  /**
   * Email the receipt to the shopper again — "I never got it" is a support
   * call, and this is its answer. Audited as `order.receipt_resend`.
   *
   * Under `orders.view` and not a permission of its own: it sends the shopper
   * their own receipt at their own address and changes nothing about the
   * order. What stops it being leaned on is the one-minute cooldown in
   * `ReceiptsService.resend`.
   */
  @RequirePermission('orders.view')
  @Post('orders/:orderId/receipt-email')
  resendReceipt(@CurrentUser() adminId: string, @Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.receipts.resend(adminId, orderId);
  }
}
