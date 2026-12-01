import { ConflictException, InternalServerErrorException, NotFoundException } from '@nestjs/common';

import type { Db } from '../db/client.js';

/**
 * A shop's report as a conversation (migration 0082).
 *
 * The report keeps its two fixed ends where they always were — the shop's
 * first words in `vendor_issues.message`, the platform's closing answer in
 * `vendor_issues.resolution` — so an app build from before the conversation
 * still reads what it read. What was said in between is in
 * `vendor_issue_messages`. The thread a screen shows is the three put together
 * here, in order: nothing is stored twice.
 */
export interface ShopIssueMessage {
  /** The message's own id; `report` and `resolution` for the two ends, which are columns of the report. */
  id: string;
  author: 'shop' | 'admin';
  body: string;
  at: string;
  /** The platform's closing answer: the last line of a closed report. */
  closing?: true;
}

export interface StoredShopIssueMessage {
  id: string;
  order_id: string;
  author: 'shop' | 'admin';
  body: string;
  created_at: string;
}

/** `vendor_issue_post`: the report is closed, and takes no more messages. */
const REPORT_CLOSED = 'SGB17';
/** `vendor_issue_post`: there is no report on this order. */
const NO_REPORT = 'SGB05';
/** PostgREST's and Postgres's words for a table that is not there. */
const MISSING_TABLE = new Set(['PGRST205', '42P01']);

let warnedMissingThread = false;

/**
 * What was written on these orders' reports after the first words, by order,
 * oldest first.
 *
 * A missing table is tolerated, as `shopIssuesFor` tolerates its own: this is
 * read with a shop's order, and the code can reach a database before the
 * migration does. A report is then its two ends, as it was. Any other error
 * throws.
 */
export async function shopIssueMessagesFor(db: Db, orderIds: string[]): Promise<Map<string, StoredShopIssueMessage[]>> {
  const byOrder = new Map<string, StoredShopIssueMessage[]>();
  if (orderIds.length === 0) return byOrder;
  const { data, error } = await db.from('vendor_issue_messages').select('id, order_id, author, body, created_at').in('order_id', orderIds);
  if (error) {
    if (MISSING_TABLE.has(error.code)) {
      if (!warnedMissingThread) {
        warnedMissingThread = true;
        console.warn('[shop issues] vendor_issue_messages does not exist yet — apply drizzle/0082_vendor_issue_thread.sql');
      }
      return byOrder;
    }
    console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
    throw new InternalServerErrorException('Database request failed');
  }
  for (const row of (data ?? []) as StoredShopIssueMessage[]) {
    const list = byOrder.get(row.order_id) ?? [];
    list.push(row);
    byOrder.set(row.order_id, list);
  }
  // ISO timestamps from one database sort as text.
  for (const list of byOrder.values()) list.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return byOrder;
}

/** The whole thread of a report: its first words, what followed, and the closing answer once there is one. */
export function shopIssueThread(
  issue: { message: string; at: string; resolution?: string | null; resolvedAt?: string | null },
  stored: StoredShopIssueMessage[] = []
): ShopIssueMessage[] {
  return [
    { id: 'report', author: 'shop', body: issue.message, at: issue.at },
    ...stored.map((m): ShopIssueMessage => ({ id: m.id, author: m.author, body: m.body, at: m.created_at })),
    ...(issue.resolution && issue.resolvedAt
      ? [{ id: 'resolution', author: 'admin', body: issue.resolution, at: issue.resolvedAt, closing: true } satisfies ShopIssueMessage]
      : []),
  ];
}

/**
 * Add a message to an order's report — as the shop, or as the platform. Who
 * may is the caller's to have checked; what the database checks, under the
 * report's lock, is that there is a report and that it is still open
 * (`vendor_issue_post`).
 */
export async function postShopIssueMessage(
  db: Db,
  input: { orderId: string; author: 'shop' | 'admin'; authorId: string; body: string }
): Promise<void> {
  const { error } = await db.rpc('vendor_issue_post', {
    p_order_id: input.orderId,
    p_author: input.author,
    p_author_id: input.authorId,
    p_body: input.body,
  });
  if (!error) return;
  if (error.code === NO_REPORT) throw new NotFoundException('Aucun signalement sur cette commande');
  if (error.code === REPORT_CLOSED) throw new ConflictException('Ce signalement est clos : il ne reçoit plus de messages.');
  // Never the database's own words to the client: they name columns and constraints.
  console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
  throw new InternalServerErrorException('Database request failed');
}

/**
 * One order's report as the shop's screens read it: the report's columns, whose
 * turn it is, and the thread. Null when the order has none.
 */
export async function readShopIssue(db: Db, orderId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await db
    .from('vendor_issues')
    .select('reason, message, at, status, resolution, resolved_at, awaiting_shop')
    .eq('order_id', orderId)
    .maybeSingle();
  if (error) {
    console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
    throw new InternalServerErrorException('Database request failed');
  }
  if (!data) return null;
  const row = data as { reason: string; message: string; at: string; status: string; resolution: string | null; resolved_at: string | null; awaiting_shop: boolean };
  const stored = (await shopIssueMessagesFor(db, [orderId])).get(orderId);
  return {
    reason: row.reason,
    message: row.message,
    at: row.at,
    status: row.status,
    resolution: row.resolution,
    resolvedAt: row.resolved_at,
    awaitingShop: Boolean(row.awaiting_shop),
    messages: shopIssueThread({ message: row.message, at: row.at, resolution: row.resolution, resolvedAt: row.resolved_at }, stored),
  };
}
