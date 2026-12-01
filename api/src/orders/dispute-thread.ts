import { randomUUID } from 'node:crypto';

import { BadRequestException, InternalServerErrorException, type Logger } from '@nestjs/common';
import { z } from 'zod';

import { MEDIA_IMAGE_TYPES, mediaImageUploadSchema, type MediaImageUploadInput } from '../catalog/media-paths.js';
import type { Db } from '../db/client.js';
import { both, bothText } from '../common/i18n/bilingual.js';

/**
 * A dispute's thread: its messages and their photos (`0070_dispute_case_file.sql`).
 *
 * A dispute used to be one message each way. It is a case file now — the
 * shopper, the shop and the platform each add to one thread, each message with
 * up to three photos — and this is the part of it the three surfaces share:
 * where a photo goes, what a message may point at, and how a thread is read.
 */

/** Private. Photos are read only through signed URLs, issued to the three parties of the dispute. */
export const DISPUTE_ATTACHMENTS_BUCKET = 'dispute-attachments';

export const MAX_DISPUTE_PHOTOS = 3;

/** How long a signed photo link lasts: long enough to read a thread, short enough to be useless when forwarded. */
const PHOTO_URL_TTL_SECONDS = 60 * 60;

/** `PGRST205` is PostgREST not knowing the table; `42P01` is Postgres saying the same. */
const MISSING_TABLE = new Set(['PGRST205', '42P01']);

/**
 * A photo's content type. The formats every reader of a dispute can draw: the
 * other side may be on Android, the administrator in Chrome, and neither draws
 * HEIC. The picker hands back JPEG once its quality is below 1, so this costs
 * nobody anything.
 */
export const disputeUploadSchema = mediaImageUploadSchema;
export type DisputeUploadInput = MediaImageUploadInput;

/** The photos a message carries: paths the API issued, three at most. */
export const disputeAttachmentsSchema = z
  .array(z.string().min(1).max(200))
  .max(MAX_DISPUTE_PHOTOS, bothText(`${MAX_DISPUTE_PHOTOS} photos au maximum`, `${MAX_DISPUTE_PHOTOS} photos at most`))
  .optional();

export type DisputeAuthor = 'customer' | 'merchant' | 'admin';

/** One message of a thread, as every surface reads it. */
export interface DisputeMessageView {
  id: string;
  author: DisputeAuthor;
  /** `request`: the platform asks `addressedTo` something. `decision`: its verdict, last in the thread. */
  kind: 'message' | 'request' | 'decision';
  addressedTo: 'customer' | 'merchant' | null;
  body: string;
  /** `url` is null when the link could not be signed: the photo exists and cannot be shown right now. */
  attachments: { path: string; url: string | null }[];
  createdAt: string;
}

/**
 * Somewhere to put one photo of a dispute.
 *
 * The same two hops as a delivery proof: the API picks the path — under the
 * order, with a random name, so the phone never names a file — and signs a
 * one-shot upload URL; the bytes go straight to Storage. The path is what the
 * message then carries, and `assertDisputeAttachments` is what holds it to
 * this order.
 */
export async function createDisputeUpload(db: Db, orderId: string, input: DisputeUploadInput) {
  return createOrderPhotoUpload(db, DISPUTE_ATTACHMENTS_BUCKET, orderId, input);
}

/**
 * Somewhere to put one photo about an order, in the bucket named — a
 * dispute's, or a shop's report's (`shop-issue-thread.ts`), which keep their
 * photos the same way: `<order_id>/<random>.<ext>`, a one-shot signed upload.
 */
export async function createOrderPhotoUpload(db: Db, bucket: string, orderId: string, input: DisputeUploadInput) {
  const path = `${orderId}/${randomUUID()}.${MEDIA_IMAGE_TYPES[input.contentType]}`;
  const { data, error } = await db.storage.from(bucket).createSignedUploadUrl(path);
  if (error || !data) throw new InternalServerErrorException(both('Impossible de préparer l’envoi du fichier', 'Could not prepare the upload'));
  return { path, uploadUrl: data.signedUrl, contentType: input.contentType };
}

/**
 * The photos a message names must be this order's, and must be there.
 *
 * Without the first half a message could show another dispute's photo —
 * somebody else's front door. Without the second, `attachments: ["x"]` is a
 * dangling string where the evidence should be.
 */
export async function assertDisputeAttachments(
  db: Db,
  orderId: string,
  paths: string[] | undefined,
  logger: Logger
): Promise<string[]> {
  return assertOrderPhotos(db, DISPUTE_ATTACHMENTS_BUCKET, orderId, paths, logger);
}

/** The same two checks, for the photos of the bucket named: this order's, and there. */
export async function assertOrderPhotos(
  db: Db,
  bucket: string,
  orderId: string,
  paths: string[] | undefined,
  logger: Pick<Logger, 'error'>
): Promise<string[]> {
  if (!paths || paths.length === 0) return [];
  const unique = [...new Set(paths)];
  const prefix = `${orderId}/`;
  for (const path of unique) {
    const name = path.startsWith(prefix) ? path.slice(prefix.length) : '';
    if (!name || name.includes('/') || name.includes('..')) throw new BadRequestException(both('Photo invalide', 'Invalid photo'));
  }

  let found: boolean[];
  try {
    found = await Promise.all(
      unique.map(async (path) => (await db.storage.from(bucket).exists(path)).data)
    );
  } catch (error) {
    logger.error(`Photo lookup in ${bucket} failed for order ${orderId}: ${String(error)}`);
    throw new InternalServerErrorException(both('Impossible de vérifier les photos', 'Could not verify the photos'));
  }
  if (found.some((there) => !there)) throw new BadRequestException(both(
    "Une photo n'a pas été reçue. Réessayez.",
    'A photo was not received. Try again.'
  ));
  return unique;
}

type MessageRow = {
  id: string;
  orderId: string;
  author: DisputeAuthor;
  kind: DisputeMessageView['kind'];
  addressedTo: DisputeMessageView['addressedTo'];
  body: string;
  attachments: string[] | null;
  createdAt: string;
};

let warnedMissingThreads = false;

/**
 * The threads of these disputes, oldest message first, each photo with a
 * signed link.
 *
 * ⚠️ A missing table is tolerated, as `reviewsFor` tolerates one: this sits on
 * the path of every order a shopper or a shop opens, and the code can reach a
 * database before the migration does. The caller then falls back on the
 * dispute's own columns (`threadFromColumns`). Any other error still throws.
 *
 * One signing call for every photo of every thread asked for, not one a photo.
 * A photo that fails to sign still appears, with no link — a reader should see
 * that a photo was sent and cannot be shown, not that none was.
 */
export async function loadDisputeThreads(
  db: Db,
  orderIds: string[],
  logger?: Pick<Logger, 'warn'>
): Promise<Map<string, DisputeMessageView[]>> {
  const threads = new Map<string, DisputeMessageView[]>();
  if (orderIds.length === 0) return threads;

  const { data, error } = await db
    .from('dispute_messages')
    .select(
      'id, orderId:order_id, author, kind, addressedTo:addressed_to, body, attachments, createdAt:created_at'
    )
    .in('order_id', orderIds)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) {
    if (MISSING_TABLE.has(error.code)) {
      if (!warnedMissingThreads) {
        warnedMissingThreads = true;
        console.warn('[disputes] dispute_messages does not exist yet — apply drizzle/0070_dispute_case_file.sql');
      }
      return threads;
    }
    throw new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
  }

  const rows = (data ?? []) as unknown as MessageRow[];
  const paths = [...new Set(rows.flatMap((row) => row.attachments ?? []))];
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const signed = await db.storage.from(DISPUTE_ATTACHMENTS_BUCKET).createSignedUrls(paths, PHOTO_URL_TTL_SECONDS);
    if (signed.error) logger?.warn(`Could not sign ${paths.length} dispute photo(s): ${signed.error.message}`);
    for (const entry of signed.data ?? []) {
      if (!entry.error && entry.path && entry.signedUrl) urls.set(entry.path, entry.signedUrl);
    }
  }

  for (const row of rows) {
    const message: DisputeMessageView = {
      id: row.id,
      author: row.author,
      kind: row.kind,
      addressedTo: row.addressedTo,
      body: row.body,
      attachments: (row.attachments ?? []).map((path) => ({ path, url: urls.get(path) ?? null })),
      createdAt: row.createdAt,
    };
    const thread = threads.get(row.orderId);
    if (thread) thread.push(message);
    else threads.set(row.orderId, [message]);
  }
  return threads;
}

/**
 * A thread rebuilt from a dispute's own columns — for a database the migration
 * has not reached, where there are no message rows to read: the shopper's
 * words, then the shop's answer if it gave one. No photos; there were none.
 */
export function threadFromColumns(dispute: {
  orderId: string;
  message: string;
  openedAt: string;
  merchantReply?: string | null;
  answeredAt?: string | null;
}): DisputeMessageView[] {
  const thread: DisputeMessageView[] = [
    {
      id: `${dispute.orderId}:opened`,
      author: 'customer',
      kind: 'message',
      addressedTo: null,
      body: dispute.message,
      attachments: [],
      createdAt: dispute.openedAt,
    },
  ];
  if (dispute.merchantReply) {
    thread.push({
      id: `${dispute.orderId}:answered`,
      author: 'merchant',
      kind: 'message',
      addressedTo: null,
      body: dispute.merchantReply,
      attachments: [],
      createdAt: dispute.answeredAt ?? dispute.openedAt,
    });
  }
  return thread;
}

/**
 * A dispute's thread as it should be read: its rows, with whatever the rows do
 * not hold taken from the dispute's own columns.
 *
 * No rows at all is a database the migration has not reached. Rows without the
 * shopper's opening, or without the shop's answer although the dispute has one,
 * is a dispute written by a server older than the thread while the table
 * already existed — the minutes between a migration and a deploy. Either way a
 * reader sees every word that was said, in order, rather than a thread that
 * starts in the middle.
 */
export function completeThread(
  rows: DisputeMessageView[] | undefined,
  dispute: Parameters<typeof threadFromColumns>[0]
): DisputeMessageView[] {
  const [opening, answer] = threadFromColumns(dispute);
  if (!rows || rows.length === 0) return answer ? [opening, answer] : [opening];

  const thread = [...rows];
  if (!thread.some((m) => m.author === 'customer')) thread.push(opening);
  if (answer && !thread.some((m) => m.author === 'merchant')) thread.push(answer);
  if (thread.length === rows.length) return rows;
  // Stable: messages written at the same instant keep the order they were read in.
  return thread
    .map((message, index) => ({ message, index }))
    .sort((a, b) => Date.parse(a.message.createdAt) - Date.parse(b.message.createdAt) || a.index - b.index)
    .map(({ message }) => message);
}

/** `dispute_post_message` refuses a decided dispute with this. */
export const DISPUTE_CLOSED = 'SGB13';
/** …and a thread that has reached its sixty messages with this. */
export const DISPUTE_FULL = 'SGB14';
