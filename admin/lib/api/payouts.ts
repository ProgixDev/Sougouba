import { apiGet, apiPost, type Page, type PageQuery } from './client';
import type { ID } from '../types';
import { t, lazy } from '../i18n';

export type PayoutAttemptStatus = 'paid' | 'skipped' | 'failed';
export type PayoutFailureReason = 'no_account' | 'stripe_error' | 'record_error' | 'insufficient_funds';
export type PayoutOwedFilter = 'all' | 'no_account' | 'failed';

export interface PayoutRunSummary {
  id: ID;
  trigger: 'schedule' | 'admin';
  status: 'running' | 'done' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  paidCount: number;
  skippedCount: number;
  failedCount: number;
  paidCad: number;
}

export interface PayoutInsights {
  owedCad: number;
  owedCouriers: number;
  owedRuns: number;
  oldestUnpaidAt: string | null;
  noAccountCad: number;
  noAccountCouriers: number;
  paid30Cad: number;
  paid30Couriers: number;
  failed30: number;
  paidAllTimeCad: number;
  lastRun: PayoutRunSummary | null;
  /** The day and hour set in Réglages, and the next run. Absent from an API older than migration 0075. */
  schedule?: PayoutScheduleView;
}

export interface PayoutScheduleView {
  /** 0 Sunday … 6 Saturday. */
  payoutWeekday: number;
  /** `HH:MM`, on a clock in `payoutTimeZone`. */
  payoutTime: string;
  /** The IANA zone the day and hour are read in. Absent from an API older than migration 0077: Montréal. */
  payoutTimeZone?: string;
  nextPayoutAt: string;
  /** `yyyy-mm-dd`, in that zone. */
  nextPayoutOn: string;
}

/** One courier with delivered, unpaid runs. */
export interface OwedCourier {
  courierId: ID;
  courierName: string;
  photoUrl: string | null;
  courierStatus: string;
  pendingCad: number;
  runCount: number;
  oldestAt: string;
  accountId: string | null;
  connectStatus: string | null;
  lastAttempt: { status: PayoutAttemptStatus; reason: PayoutFailureReason | null; error: string | null; at: string } | null;
}

/** One courier's line in one run. */
export interface PayoutAttempt {
  id: ID;
  runId: ID;
  trigger: 'schedule' | 'admin';
  courierId: ID;
  courierName: string | null;
  amountCad: number;
  runCount: number;
  status: PayoutAttemptStatus;
  reason: PayoutFailureReason | null;
  error: string | null;
  stripeTransferId: string | null;
  createdAt: string;
}

export interface PayoutRun extends PayoutRunSummary {
  actorName: string | null;
  error: string | null;
}

export interface PayoutRunResult {
  runId: ID;
  paid: number;
  skipped: number;
  failed: number;
  totalCad: number;
}

export function getPayoutInsights(): Promise<PayoutInsights> {
  return apiGet<PayoutInsights>('/admin/payouts/insights');
}

export function listOwed(filter: PayoutOwedFilter, search: string, page: PageQuery): Promise<Page<OwedCourier>> {
  return apiGet<Page<OwedCourier>>('/admin/payouts/owed', {
    filter,
    search: search.trim() || undefined,
    offset: page.offset,
    limit: page.limit,
    sort: page.sort,
    dir: page.dir,
  });
}

export function listPayoutAttempts(status: PayoutAttemptStatus | undefined, page: PageQuery): Promise<Page<PayoutAttempt>> {
  return apiGet<Page<PayoutAttempt>>('/admin/payouts/attempts', { status, offset: page.offset, limit: page.limit });
}

export function listPayoutRuns(page: PageQuery): Promise<Page<PayoutRun>> {
  return apiGet<Page<PayoutRun>>('/admin/payouts/runs', { offset: page.offset, limit: page.limit });
}

/** Pays every courier owed money who has a Stripe account. Written to the audit log. */
export function runPayouts(): Promise<PayoutRunResult> {
  return apiPost<PayoutRunResult>('/admin/payouts/run');
}

export const FAILURE_REASON_LABELS: Record<PayoutFailureReason, string> = lazy(() => ({
  no_account: t('payouts.failureReason.no_account'),
  stripe_error: t('payouts.failureReason.stripe_error'),
  record_error: t('payouts.failureReason.record_error'),
  insufficient_funds: t('payouts.failureReason.insufficient_funds'),
}));

// ── the shops ───────────────────────────────────────────────────────────────

/** One shop with something owed either way. */
export interface OwedMerchant {
  vendorId: ID;
  vendorName: string;
  /** What the next payment would be. Negative when refunds outweigh what has been delivered since. */
  pendingCad: number;
  orderCount: number;
  /** What earlier refunds take off this payment (zero or negative). */
  adjustmentsCad: number;
  oldestAt: string | null;
  hasStripeAccount: boolean;
}

export interface MerchantsOwed {
  /** False while the server has no start date for paying shops (`MERCHANT_PAYOUTS_FROM`): nothing is sent. */
  enabled: boolean;
  /** `2026-12-01` — orders delivered before it are not paid through the platform. */
  from: string | null;
  shops: OwedMerchant[];
}

export type MerchantPayoutStatus = 'pending' | 'paid' | 'failed';

/** One payment to a shop, made or refused. */
export interface MerchantPayout {
  id: ID;
  vendorId: ID;
  vendor: { name: string } | null;
  amountCad: number;
  orderCount: number;
  adjustmentsCad: number;
  status: MerchantPayoutStatus;
  trigger: 'schedule' | 'admin';
  reason: 'stripe_error' | 'record_error' | 'insufficient_funds' | null;
  error: string | null;
  stripeTransferId: string | null;
  createdAt: string;
  paidAt: string | null;
}

export interface MerchantPayoutRunResult {
  enabled: boolean;
  paid: number;
  /** Shops owed money that cannot receive it yet: no Stripe account, or one Stripe has not cleared. */
  skipped: number;
  failed: number;
  totalCad: number;
}

/**
 * The Stripe balance beside what the next runs will draw on it, and the payouts
 * already refused for want of it — `GET /admin/payouts/balance`.
 */
export interface PayoutBalance {
  /** False when Stripe is not configured on the server: no balance to show. */
  configured: boolean;
  availableCad: number | null;
  /** Card payments not yet available: they become so over the next days. */
  pendingCad: number | null;
  couriersDueCad: number;
  shopsDueCad: number;
  dueCad: number;
  /** What the available balance lacks to pay everyone due; 0 when it covers them. */
  shortCad: number | null;
  /** Refused for want of balance, waiting for it — retried automatically. */
  refused: { couriers: number; couriersCad: number; shops: { name: string; amountCad: number }[] };
}

export function getPayoutBalance(): Promise<PayoutBalance> {
  return apiGet<PayoutBalance>('/admin/payouts/balance');
}

export function getMerchantsOwed(): Promise<MerchantsOwed> {
  return apiGet<MerchantsOwed>('/admin/payouts/merchants/owed');
}

export function listMerchantPayouts(page: PageQuery, vendorId?: ID): Promise<Page<MerchantPayout>> {
  return apiGet<Page<MerchantPayout>>('/admin/payouts/merchants/history', { vendorId, offset: page.offset, limit: page.limit });
}

/** Pays every shop owed money that Stripe can pay. Each payment is written to the audit log. */
export function runMerchantPayouts(): Promise<MerchantPayoutRunResult> {
  return apiPost<MerchantPayoutRunResult>('/admin/payouts/merchants/run');
}

/**
 * Where one shop's Stripe account stands, asked of Stripe by the API.
 * `unavailable`: Stripe could not be asked — not the same as "not linked".
 */
export type MerchantAccountState = 'not_started' | 'onboarding' | 'review' | 'active' | 'unavailable';

export const MERCHANT_ACCOUNT_LABELS: Record<MerchantAccountState, string> = lazy(() => ({
  not_started: t('payouts.merchantAccount.not_started'),
  onboarding: t('payouts.merchantAccount.onboarding'),
  review: t('payouts.merchantAccount.review'),
  active: t('payouts.merchantAccount.active'),
  unavailable: t('payouts.merchantAccount.unavailable'),
}));

export async function getMerchantAccountState(vendorId: ID): Promise<MerchantAccountState> {
  const { state } = await apiGet<{ state: MerchantAccountState }>(`/admin/payouts/merchants/${vendorId}/account`);
  return state;
}
