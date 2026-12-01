import type { ID, Order, OrderStatus, ShopIssue, ShopIssueReason } from '../types';
import { ApiError, merchantApiGet, merchantApiPost, type Page } from './client';
import { t } from '../i18n';

/**
 * Order reads for the **merchant portal**, from the API's merchant endpoints.
 *
 * `/vendors/me/orders` resolves the shop from the caller's own token, so there
 * is no `vendorId` to pass and none a merchant could swap: another shop's order
 * id answers 404 on the server. (This used to be a localStorage mock that
 * filtered by `vendorId` in the browser.)
 */

/**
 * One page of the shop's orders, newest first, filtered by the API. The search
 * matches the customer's name, or a whole order id.
 */
export async function listMerchantOrders(
  filters: { status?: OrderStatus; search?: string },
  page: { offset: number; limit: number }
): Promise<Page<Order>> {
  return merchantApiGet<Page<Order>>('/vendors/me/orders', {
    status: filters.status,
    search: filters.search?.trim() || undefined,
    offset: page.offset,
    limit: page.limit,
  });
}

/**
 * Whether the shop's order queue has moved — `ordersPulse` in the API. One
 * cheap read, for `NewOrderWatch`, which asks every few seconds: the order
 * list itself costs the server ten database reads, and nearly every time the
 * answer would be the one already on screen. `signature` changes when an order
 * joins the queue, leaves it or moves a step: compare it, do not read it.
 */
export interface OrdersPulse {
  /** Orders placed and not yet answered by the shop. */
  waiting: number;
  /** When the newest of those was placed; null when none waits. */
  newestWaitingAt: string | null;
  /** Orders in progress: neither delivered nor cancelled. */
  active: number;
  signature: string;
}

/**
 * Against a server older than the pulse, the question is put the way it was
 * before it existed: the list of waiting orders, one row and the total. Such a
 * server reads "pulse" as an order id and refuses it (400) — or, older still,
 * has no such route (404). Costlier and coarser — it only sees orders that
 * wait, not one moving a step — but the badge and the chime keep working
 * whichever of the portal and the server was deployed first.
 */
export async function getOrdersPulse(): Promise<OrdersPulse> {
  try {
    return await merchantApiGet<OrdersPulse>('/vendors/me/orders/pulse');
  } catch (error) {
    if (!(error instanceof ApiError) || (error.status !== 400 && error.status !== 404)) throw error;
    const waiting = await listMerchantOrders({ status: 'pending' }, { offset: 0, limit: 1 });
    const newest = waiting.items[0]?.createdAt ?? null;
    return { waiting: waiting.total, newestWaitingAt: newest, active: waiting.total, signature: `${waiting.total}:${newest ?? ''}` };
  }
}

/** What a dispute photo may be — what every reader of the thread can draw. */
export const DISPUTE_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/**
 * Send one photo of the shop's answer to Storage and return the path the reply
 * then carries. Two hops, as in the app: the API signs a one-shot upload URL
 * under this order, the bytes go straight to Storage.
 */
export async function uploadDisputePhoto(orderId: ID, file: File): Promise<string> {
  return uploadOrderPhoto(`/vendors/me/orders/${orderId}/dispute/upload`, file);
}

/**
 * The same two hops for one photo of the shop's own report to Sougouba — sent
 * with the report, or with a message added to it.
 */
export async function uploadShopIssuePhoto(orderId: ID, file: File): Promise<string> {
  return uploadOrderPhoto(`/vendors/me/orders/${orderId}/issue/upload`, file);
}

async function uploadOrderPhoto(endpoint: string, file: File): Promise<string> {
  const { path, uploadUrl } = await merchantApiPost<{ path: string; uploadUrl: string }>(endpoint, { contentType: file.type });
  let response: Response;
  try {
    response = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
  } catch {
    throw new ApiError(0, t('common.upload.network'));
  }
  if (!response.ok) throw new ApiError(response.status, t('common.upload.failed'));
  return path;
}

/** The shop's message in a dispute's thread: its answer, then anything it adds, each with up to three photos. */
export async function replyToDispute(orderId: ID, message: string, attachments: string[]): Promise<Order> {
  return merchantApiPost<Order>(`/vendors/me/orders/${orderId}/dispute/reply`, {
    message,
    ...(attachments.length ? { attachments } : {}),
  });
}

/**
 * The shop reports a problem on one of its orders to Sougouba. One per order:
 * a second is refused, and the refusal throws with the server's sentence.
 */
export async function reportShopIssue(orderId: ID, input: { reason: ShopIssueReason; message: string; attachments?: string[] }): Promise<ShopIssue> {
  return merchantApiPost<ShopIssue>(`/vendors/me/orders/${orderId}/issue`, input);
}

/**
 * The shop adds a message to its report on the order — an answer to what
 * Sougouba asked, or something more to say — while the report is open. Answers
 * with the report as it now stands, conversation included.
 */
export async function replyToShopIssue(orderId: ID, body: string, attachments: string[] = []): Promise<ShopIssue> {
  return merchantApiPost<ShopIssue>(`/vendors/me/orders/${orderId}/issue/messages`, { body, ...(attachments.length ? { attachments } : {}) });
}

/** `undefined` for an order that is not this shop's — or not there at all; the API answers both alike. */
export async function getMerchantOrder(id: ID): Promise<Order | undefined> {
  try {
    return await merchantApiGet<Order>(`/vendors/me/orders/${id}`);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return undefined;
    throw error;
  }
}
