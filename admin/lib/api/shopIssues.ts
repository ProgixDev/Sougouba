import { apiGet, apiGetOrNull, apiPatch, type Page, type PageQuery } from './client';
import type { AdminShopIssue, AdminShopIssueDetail, CourierIssueStatus, ID } from '../types';

/** What shops reported on their orders. Keyed by order id, one page by report date — like the couriers' queue. */
export async function listShopIssues(status: CourierIssueStatus | undefined, page: PageQuery): Promise<Page<AdminShopIssue>> {
  return apiGet<Page<AdminShopIssue>>('/admin/shop-issues', { status, offset: page.offset, limit: page.limit, dir: page.dir });
}

export async function getShopIssue(orderId: ID): Promise<AdminShopIssueDetail | null> {
  return apiGetOrNull<AdminShopIssueDetail>(`/admin/shop-issues/${orderId}`);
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
