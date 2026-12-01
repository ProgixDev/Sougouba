import { apiGet, apiGetOrNull, apiPatch, apiPost, type Page, type PageQuery } from './client';
import type { AdminCourierIssue, AdminCourierIssueDetail, CourierIssueStatus, ID } from '../types';

/** Keyed by order id, like disputes — `courier_issues`' primary key is `order_id`. */
/** One page by report date; the API only sorts by date, so `sort` is not sent. */
export async function listCourierIssues(status: CourierIssueStatus | undefined, page: PageQuery): Promise<Page<AdminCourierIssue>> {
  return apiGet<Page<AdminCourierIssue>>('/admin/courier-issues', { status, offset: page.offset, limit: page.limit, dir: page.dir });
}

export async function getCourierIssue(orderId: ID): Promise<AdminCourierIssueDetail | null> {
  return apiGetOrNull<AdminCourierIssueDetail>(`/admin/courier-issues/${orderId}`);
}

/**
 * Write to the courier on their incident without closing it — an instruction,
 * a question. They are told and can answer from the app; the server sends back
 * the incident as it then stands.
 */
export async function replyToCourierIssue(orderId: ID, body: string): Promise<AdminCourierIssueDetail> {
  return apiPost<AdminCourierIssueDetail>(`/admin/courier-issues/${orderId}/messages`, { body });
}

/**
 * Close a courier issue.
 *
 * ⚠️ **`note` is now required** (minimum 5 characters, enforced server-side).
 * The mock's version took no argument at all — a click flipped the status and
 * recorded nothing about why. The note is the answer the courier reads, and
 * what whoever opens the incident later sees was done about a courier
 * reporting a locked building.
 *
 * The order's own status is deliberately untouched: resolving the report is not
 * the same as the delivery having succeeded.
 */
export async function resolveCourierIssue(orderId: ID, note: string): Promise<void> {
  await apiPatch(`/admin/courier-issues/${orderId}/resolve`, { note });
}
