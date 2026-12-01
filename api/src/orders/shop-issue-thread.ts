import { ConflictException, InternalServerErrorException, NotFoundException, type Logger } from '@nestjs/common';
import type { MediaImageUploadInput } from '../catalog/media-paths.js';
import type { Db } from '../db/client.js';
import { assertOrderPhotos, createOrderPhotoUpload } from './dispute-thread.js';
import { both } from '../common/i18n/bilingual.js';

/**
 * A shop's report as a conversation (migrations 0082, 0083).
 *
 * The report keeps its two fixed ends where they always were — the shop's
 * first words in `vendor_issues.message`, the platform's closing answer in
 * `vendor_issues.resolution` — so an app build from before the conversation
 * still reads what it read. What was said in between is in
 * `vendor_issue_messages`. The thread a screen shows is the three put together
 * here, in order: nothing is stored twice.
 *
 * The report and each message after it may carry up to three photos, kept the
 * way a dispute's are (`dispute-thread.ts`): in a private bucket, under the
 * order, read through short-lived signed links.
 */

/** Private. Read only through signed URLs, issued to the shop that reported and to the back office. */
export const SHOP_ISSUE_ATTACHMENTS_BUCKET = 'shop-issue-attachments';

/** How long a signed photo link lasts: long enough to read a thread, short enough to be useless when forwarded. */
const PHOTO_URL_TTL_SECONDS = 60 * 60;

export interface ShopIssueMessage {
  /** The message's own id; `report` and `resolution` for the two ends, which are columns of the report. */
  id: string;
  author: 'shop' | 'admin';
  body: string;
  at: string;
  /** `url` is null when the link could not be signed: the photo exists and cannot be shown right now. */
  attachments: { path: string; url: string | null }[];
  /** The platform's closing answer: the last line of a closed report. */
  closing?: true;
}

export interface StoredShopIssueMessage {
  id: string;
  order_id: string;
  author: 'shop' | 'admin';
  body: string;
  attachments?: string[] | null;
  created_at: string;
}

/** A report's own columns, as the thread needs them. */
export interface ShopIssueEnds {
  message: string;
  at: string;
  resolution?: string | null;
  resolvedAt?: string | null;
  /** The photos sent with the report itself. */
  attachments?: string[] | null;
}

/** `vendor_issue_post`: the report is closed, and takes no more messages. */
const REPORT_CLOSED = 'SGB17';
/** `vendor_issue_post`: there is no report on this order. */
const NO_REPORT = 'SGB05';
/** PostgREST's and Postgres's words for a table that is not there. */
const MISSING_TABLE = new Set(['PGRST205', '42P01']);

let warnedMissingThread = false;

/**
 * Somewhere to put one photo of a report on this order: a one-shot signed
 * upload under the order, named by the API. Whose order it is, is the
 * caller's to have checked.
 */
export function createShopIssueUpload(db: Db, orderId: string, input: MediaImageUploadInput) {
  return createOrderPhotoUpload(db, SHOP_ISSUE_ATTACHMENTS_BUCKET, orderId, input);
}

/** The photos a report or a message names must be this order's, and must be there. */
export function assertShopIssueAttachments(db: Db, orderId: string, paths: string[] | undefined, logger: Pick<Logger, 'error'>) {
  return assertOrderPhotos(db, SHOP_ISSUE_ATTACHMENTS_BUCKET, orderId, paths, logger);
}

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
  const { data, error } = await db.from('vendor_issue_messages').select('id, order_id, author, body, attachments, created_at').in('order_id', orderIds);
  if (error) {
    if (MISSING_TABLE.has(error.code)) {
      if (!warnedMissingThread) {
        warnedMissingThread = true;
        console.warn('[shop issues] vendor_issue_messages does not exist yet — apply drizzle/0082_vendor_issue_thread.sql');
      }
      return byOrder;
    }
    console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
    throw new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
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

/**
 * The whole thread of a report: its first words, what followed, and the
 * closing answer once there is one — each photo with its signed link from
 * `urls`, or none when it could not be signed.
 */
export function shopIssueThread(issue: ShopIssueEnds, stored: StoredShopIssueMessage[] = [], urls: Map<string, string> = new Map()): ShopIssueMessage[] {
  const photos = (paths: string[] | null | undefined) => (paths ?? []).map((path) => ({ path, url: urls.get(path) ?? null }));
  return [
    { id: 'report', author: 'shop', body: issue.message, at: issue.at, attachments: photos(issue.attachments) },
    ...stored.map((m): ShopIssueMessage => ({ id: m.id, author: m.author, body: m.body, at: m.created_at, attachments: photos(m.attachments) })),
    ...(issue.resolution && issue.resolvedAt
      ? [{ id: 'resolution', author: 'admin', body: issue.resolution, at: issue.resolvedAt, attachments: [], closing: true } satisfies ShopIssueMessage]
      : []),
  ];
}

/**
 * The threads of these reports, by order, photos signed.
 *
 * One read of the messages and one signing call for every photo of every
 * thread asked for — not one a report. A photo that fails to sign still
 * appears, with no link: a reader should see that a photo was sent and cannot
 * be shown, not that none was.
 */
export async function loadShopIssueThreads(
  db: Db,
  issues: (ShopIssueEnds & { orderId: string })[],
  logger?: Pick<Logger, 'warn'>
): Promise<Map<string, ShopIssueMessage[]>> {
  const threads = new Map<string, ShopIssueMessage[]>();
  if (issues.length === 0) return threads;
  const stored = await shopIssueMessagesFor(db, issues.map((i) => i.orderId));

  const paths = [
    ...new Set([
      ...issues.flatMap((i) => i.attachments ?? []),
      ...[...stored.values()].flatMap((list) => list.flatMap((m) => m.attachments ?? [])),
    ]),
  ];
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const signed = await db.storage.from(SHOP_ISSUE_ATTACHMENTS_BUCKET).createSignedUrls(paths, PHOTO_URL_TTL_SECONDS);
    if (signed.error) logger?.warn(`Could not sign ${paths.length} shop report photo(s): ${signed.error.message}`);
    for (const entry of signed.data ?? []) {
      if (!entry.error && entry.path && entry.signedUrl) urls.set(entry.path, entry.signedUrl);
    }
  }

  for (const issue of issues) threads.set(issue.orderId, shopIssueThread(issue, stored.get(issue.orderId), urls));
  return threads;
}

/**
 * Add a message to an order's report — as the shop, or as the platform. Who
 * may is the caller's to have checked, and so are the photos
 * (`assertShopIssueAttachments`); what the database checks, under the report's
 * lock, is that there is a report and that it is still open
 * (`vendor_issue_post`).
 */
export async function postShopIssueMessage(
  db: Db,
  input: { orderId: string; author: 'shop' | 'admin'; authorId: string; body: string; attachments?: string[] }
): Promise<void> {
  const { error } = await db.rpc('vendor_issue_post', {
    p_order_id: input.orderId,
    p_author: input.author,
    p_author_id: input.authorId,
    p_body: input.body,
    // Named only when there are some: a database from before the photos (0083) does not know the argument.
    ...(input.attachments?.length ? { p_attachments: input.attachments } : {}),
  });
  if (!error) return;
  if (error.code === NO_REPORT) throw new NotFoundException(both('Aucun signalement sur cette commande', 'No report on this order'));
  if (error.code === REPORT_CLOSED) throw new ConflictException(both(
    'Ce signalement est clos : il ne reçoit plus de messages.',
    'This report is closed: it no longer takes messages.'
  ));
  // Never the database's own words to the client: they name columns and constraints.
  console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
  throw new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
}

/**
 * One order's report as the shop's screens read it: the report's columns, whose
 * turn it is, and the thread. Null when the order has none.
 */
export async function readShopIssue(db: Db, orderId: string, logger?: Pick<Logger, 'warn'>): Promise<Record<string, unknown> | null> {
  const { data, error } = await db
    .from('vendor_issues')
    .select('reason, message, at, status, resolution, resolved_at, awaiting_shop, attachments')
    .eq('order_id', orderId)
    .maybeSingle();
  if (error) {
    console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
    throw new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
  }
  if (!data) return null;
  const row = data as {
    reason: string;
    message: string;
    at: string;
    status: string;
    resolution: string | null;
    resolved_at: string | null;
    awaiting_shop: boolean;
    attachments: string[] | null;
  };
  const ends = { orderId, message: row.message, at: row.at, resolution: row.resolution, resolvedAt: row.resolved_at, attachments: row.attachments };
  const threads = await loadShopIssueThreads(db, [ends], logger);
  return {
    reason: row.reason,
    message: row.message,
    at: row.at,
    status: row.status,
    resolution: row.resolution,
    resolvedAt: row.resolved_at,
    awaitingShop: Boolean(row.awaiting_shop),
    messages: threads.get(orderId) ?? shopIssueThread(ends),
  };
}
