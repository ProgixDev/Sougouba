import { apiGet, apiGetOrNull, apiPatch, apiPost, type Page, type PageQuery } from './client';
import type { AdminShopIssue, AdminShopIssueDetail, CourierIssueStatus, ID } from '../types';

/** What shops reported on their orders. Keyed by order id, one page by report date — like the couriers' queue. */
export async function listShopIssues(status: CourierIssueStatus | undefined, page: PageQuery): Promise<Page<AdminShopIssue>> {
  return apiGet<Page<AdminShopIssue>>('/admin/shop-issues', { status, offset: page.offset, limit: page.limit, dir: page.dir });
}

export async function getShopIssue(orderId: ID): Promise<AdminShopIssueDetail | null> {
  return apiGetOrNull<AdminShopIssueDetail>(`/admin/shop-issues/${orderId}`);
}

/**
 * Write to the shop on its report without closing it — a question, or word of
 * what is being done. The shop gets a push and can answer from its app or its
 * portal; the report then waits on it. Answers with the report as it now
 * stands. Refused (409) once the report is closed.
 */
export async function replyToShopIssue(orderId: ID, body: string): Promise<AdminShopIssueDetail> {
  return apiPost<AdminShopIssueDetail>(`/admin/shop-issues/${orderId}/messages`, { body });
}

/**
 * Close a shop's report. `note` is required (5 characters at least, enforced
 * server-side): it is kept beside what the shop wrote, and it is what the shop
 * reads as the answer — a push tells it the report was dealt with.
 *
 * The order itself is not touched.
 */
export async function resolveShopIssue(orderId: ID, note: string): Promise<void> {
  await apiPatch(`/admin/shop-issues/${orderId}/resolve`, { note });
}
