import { formatDate } from '@/lib/format';

/**
 * The last day of a shop's free period, written out.
 *
 * The period ends at midnight, so the instant it ends belongs to the day
 * *after* the last free one. Printing that instant would read "free until the
 * 30th" to a shop taken offline as the 30th begins — a day it thought it had.
 * The server words its notifications the same way (`lastDay` in
 * `api/src/notifications/messages.ts`).
 */
export function lastFreeDay(freeUntil: string): string {
  return formatDate(new Date(new Date(freeUntil).getTime() - 1).toISOString());
}
