import { apiGet, apiGetOrNull, apiPost, type Page, type PageQuery } from './client';
import type { AdminCourierChange, AdminCourierDetail, AdminCourierListItem, AdminCourierStatus, ID } from '../types';

/**
 * The courier approval queue — the same shape as `vendors.ts`, and the same two
 * corrections: `rejected` is its own terminal state (the mock conflated it with
 * `suspended`), and the reason lives on the row as `statusReason` rather than in
 * a separate localStorage notes map.
 */
/** One page, filtered, searched (name or city) and sorted by the API. */
export async function listCouriers(
  filters: { status?: AdminCourierStatus; search?: string },
  page: PageQuery
): Promise<Page<AdminCourierListItem>> {
  return apiGet<Page<AdminCourierListItem>>('/admin/couriers', {
    status: filters.status,
    search: filters.search?.trim() || undefined,
    ...page,
  });
}

export async function getCourier(id: ID): Promise<AdminCourierDetail | null> {
  return apiGetOrNull<AdminCourierDetail>(`/admin/couriers/${id}`);
}

export async function approveCourier(id: ID): Promise<void> {
  await apiPost(`/admin/couriers/${id}/approve`, {});
}

/**
 * Neither a yes nor a no: the file goes back to the courier with `reason` —
 * what has to be fixed — and returns to the queue once they have corrected it
 * in the app. Only for a file that is waiting.
 */
export async function requestCourierChanges(id: ID, reason: string): Promise<void> {
  await apiPost(`/admin/couriers/${id}/request-changes`, { reason });
}

/** Terminal — the API will not approve a rejected file afterwards. */
export async function rejectCourier(id: ID, reason: string): Promise<void> {
  await apiPost(`/admin/couriers/${id}/reject`, { reason });
}

/**
 * Reversible. Also forces the courier offline in the same write, so a suspended
 * courier cannot keep receiving dispatch offers.
 */
export async function suspendCourier(id: ID, reason: string): Promise<void> {
  await apiPost(`/admin/couriers/${id}/suspend`, { reason });
}

// ── changes to an approved file ─────────────────────────────────────────────

/**
 * The changes couriers asked to their approved files and nobody has decided —
 * oldest first. A courier goes on working on the file as it stands while one
 * waits. The papers are named, without links: those are on the courier's page.
 */
export async function listCourierChanges(page: PageQuery): Promise<Page<AdminCourierChange>> {
  return apiGet<Page<AdminCourierChange>>('/admin/courier-changes', { status: 'pending', offset: page.offset, limit: page.limit });
}

/** Writes the request onto the file — name, vehicle, licence, insurance, papers — and tells the courier. */
export async function approveCourierChange(id: ID): Promise<void> {
  await apiPost(`/admin/courier-changes/${id}/approve`, {});
}

/** Leaves the file as it is. `reason` is what the courier reads in the app. */
export async function rejectCourierChange(id: ID, reason: string): Promise<void> {
  await apiPost(`/admin/courier-changes/${id}/reject`, { reason });
}
