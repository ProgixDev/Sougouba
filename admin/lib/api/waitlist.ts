import { apiGet } from './client';

/** One address left in the web site's « Me prévenir » form (migration 0093). */
export interface WaitlistEntry {
  id: string;
  email: string;
  /** Where it was left: `landing` for the site's home page. */
  source: string;
  createdAt: string;
}

/** Everyone on the list, newest first, and how many there are. */
export async function getWaitlist(): Promise<{ total: number; entries: WaitlistEntry[] }> {
  return apiGet<{ total: number; entries: WaitlistEntry[] }>('/admin/waitlist');
}
