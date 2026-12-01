import { ConflictException, InternalServerErrorException, NotFoundException } from '@nestjs/common';

import { both } from '../common/i18n/bilingual.js';
import type { Db } from '../db/client.js';

/**
 * A courier's incident as a conversation (migration 0085), and the wait at a
 * door nobody opens.
 *
 * The incident keeps its two fixed ends where a screen expects them — the
 * courier's first words in `courier_issues.message`, the closing answer in
 * `courier_issues.resolution` — and what was said in between is in
 * `courier_issue_messages`. The thread a screen shows is the three put
 * together here, in order: nothing is stored twice.
 *
 * Two of its lines may not be anyone's words. An incident the customer-absent
 * procedure opened starts with a sentence the database wrote, and one a
 * delivery closed ends with another. They are stored in French, for a reader
 * of the table; a screen is told which they are (`kind`) and says them in the
 * language it is showing.
 */

/**
 * How long a courier waits at the door, once the customer has been told, when
 * nothing says otherwise. The figure in force is the back office's
 * (`platform_settings.customer_absent_wait_min`), and each wait keeps the one
 * it started with (`order_deliveries.absent_wait_min`).
 */
export const DEFAULT_CUSTOMER_ABSENT_WAIT_MIN = 5;

export interface AbsentWait {
  startedAt: string;
  minutes: number;
  /** From when the order may be left at the door. */
  readyAt: string;
}

/** A length of wait that can be counted with: the figure given, or the default when it is missing or absurd. */
export function absentWaitMinutes(value: unknown): number {
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes >= 1 ? Math.round(minutes) : DEFAULT_CUSTOMER_ABSENT_WAIT_MIN;
}

/** The wait of `minutes` that started at `startedAt`, as a screen counts it down. */
export function absentWaitFrom(startedAt: string, minutes?: unknown): AbsentWait {
  const length = absentWaitMinutes(minutes);
  // Normalised: the database writes `…+00:00` with microseconds, a screen compares ISO strings.
  const started = new Date(startedAt);
  return { startedAt: started.toISOString(), minutes: length, readyAt: new Date(started.getTime() + length * 60_000).toISOString() };
}

/** Whole minutes still to wait at `now`, rounded up: 0 once the order may be left. */
export function absentWaitLeftMin(wait: AbsentWait, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((Date.parse(wait.readyAt) - now.getTime()) / 60_000));
}

export interface CourierIssueMessage {
  /** The message's own id; `report` and `resolution` for the two ends, which are columns of the incident. */
  id: string;
  author: 'courier' | 'admin';
  body: string;
  at: string;
  /** The closing answer: the last line of a closed incident. */
  closing?: true;
  /**
   * A line nobody typed: the wait at the door opening the incident
   * (`absent_wait`), or the delivery closing it — the order left at the door
   * (`left_at_door`), or handed to a customer who turned up (`handed_over`).
   */
  kind?: 'absent_wait' | 'left_at_door' | 'handed_over';
}

export interface StoredCourierIssueMessage {
  id: string;
  order_id: string;
  author: 'courier' | 'admin';
  body: string;
  created_at: string;
}

/** An incident's own columns, as the thread needs them. */
export interface CourierIssueEnds {
  message: string;
  at: string;
  automatic?: boolean | null;
  resolution?: string | null;
  resolvedAt?: string | null;
  /** Null when no administrator closed it: the delivery did. */
  resolvedBy?: string | null;
}

/** `courier_issue_post`: the incident is closed, and takes no more messages. */
const INCIDENT_CLOSED = 'SGB17';
/** `courier_issue_post`: there is no incident on this order. */
const NO_INCIDENT = 'SGB05';

function dbFailure(error: { code?: string; message: string; details?: string | null; hint?: string | null }): never {
  // Never the database's own words to the client: they name columns and constraints.
  console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
  throw new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
}

/** What was written on these orders' incidents after the first words, by order, oldest first. */
export async function courierIssueMessagesFor(db: Db, orderIds: string[]): Promise<Map<string, StoredCourierIssueMessage[]>> {
  const byOrder = new Map<string, StoredCourierIssueMessage[]>();
  if (orderIds.length === 0) return byOrder;
  const { data, error } = await db.from('courier_issue_messages').select('id, order_id, author, body, created_at').in('order_id', orderIds);
  if (error) dbFailure(error);
  for (const row of (data ?? []) as StoredCourierIssueMessage[]) {
    const list = byOrder.get(row.order_id) ?? [];
    list.push(row);
    byOrder.set(row.order_id, list);
  }
  // ISO timestamps from one database sort as text.
  for (const list of byOrder.values()) list.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return byOrder;
}

/**
 * The whole thread of an incident: its first words, what followed, and the
 * closing answer once there is one. `leftAtDoor` is how the delivery ended,
 * for an incident the delivery closed.
 */
export function courierIssueThread(issue: CourierIssueEnds, stored: StoredCourierIssueMessage[] = [], leftAtDoor = false): CourierIssueMessage[] {
  const closedByDelivery = Boolean(issue.resolution && issue.resolvedAt && !issue.resolvedBy);
  return [
    { id: 'report', author: 'courier', body: issue.message, at: issue.at, ...(issue.automatic ? { kind: 'absent_wait' as const } : {}) },
    ...stored.map((m): CourierIssueMessage => ({ id: m.id, author: m.author, body: m.body, at: m.created_at })),
    ...(issue.resolution && issue.resolvedAt
      ? [
          {
            id: 'resolution',
            author: 'admin',
            body: issue.resolution,
            at: issue.resolvedAt,
            closing: true,
            ...(closedByDelivery ? { kind: leftAtDoor ? ('left_at_door' as const) : ('handed_over' as const) } : {}),
          } satisfies CourierIssueMessage,
        ]
      : []),
  ];
}

/**
 * The threads of these incidents, by order: one read of the messages for all
 * of them, and one of the proofs for those a delivery closed.
 */
export async function loadCourierIssueThreads(db: Db, issues: (CourierIssueEnds & { orderId: string })[]): Promise<Map<string, CourierIssueMessage[]>> {
  const threads = new Map<string, CourierIssueMessage[]>();
  if (issues.length === 0) return threads;
  const stored = await courierIssueMessagesFor(db, issues.map((i) => i.orderId));

  const closedByDelivery = issues.filter((i) => i.resolution && i.resolvedAt && !i.resolvedBy).map((i) => i.orderId);
  const leftAtDoor = new Set<string>();
  if (closedByDelivery.length > 0) {
    const { data, error } = await db.from('delivery_proofs').select('order_id, left_at_door').in('order_id', closedByDelivery);
    if (error) dbFailure(error);
    for (const row of (data ?? []) as { order_id: string; left_at_door: boolean }[]) if (row.left_at_door) leftAtDoor.add(row.order_id);
  }

  for (const issue of issues) threads.set(issue.orderId, courierIssueThread(issue, stored.get(issue.orderId), leftAtDoor.has(issue.orderId)));
  return threads;
}

/**
 * Add a message to an order's incident — as the courier, or as the platform.
 * Who may is the caller's to have checked; what the database checks, under the
 * incident's lock, is that there is one and that it is still open
 * (`courier_issue_post`).
 */
export async function postCourierIssueMessage(
  db: Db,
  input: { orderId: string; author: 'courier' | 'admin'; authorId: string; body: string }
): Promise<void> {
  const { error } = await db.rpc('courier_issue_post', {
    p_order_id: input.orderId,
    p_author: input.author,
    p_author_id: input.authorId,
    p_body: input.body,
  });
  if (!error) return;
  if (error.code === NO_INCIDENT) throw new NotFoundException(both('Aucun incident livreur sur cette commande', 'No courier issue on this order'));
  if (error.code === INCIDENT_CLOSED) {
    throw new ConflictException(both('Cet incident est clos : il ne reçoit plus de messages.', 'This incident is closed: it no longer takes messages.'));
  }
  dbFailure(error);
}

export interface CourierIssueView {
  reason: string;
  message: string;
  at: string;
  status: string;
  /** The customer-absent procedure opened it: `message` is a stored sentence, not the courier's words. */
  automatic: boolean;
  /** On an open incident: true when the platform wrote last and the courier is to answer. */
  awaitingCourier: boolean;
  resolution: string | null;
  resolvedAt: string | null;
  messages: CourierIssueMessage[];
}

/** One order's incident as the courier's screens read it: its columns, whose turn it is, and the thread. Null when the order has none. */
export async function readCourierIssue(db: Db, orderId: string): Promise<CourierIssueView | null> {
  const { data, error } = await db
    .from('courier_issues')
    .select('reason, message, at, status, automatic, awaiting_courier, resolution, resolved_at, resolved_by')
    .eq('order_id', orderId)
    .maybeSingle();
  if (error) dbFailure(error);
  if (!data) return null;
  const row = data as {
    reason: string;
    message: string;
    at: string;
    status: string;
    automatic: boolean;
    awaiting_courier: boolean;
    resolution: string | null;
    resolved_at: string | null;
    resolved_by: string | null;
  };
  const ends = { orderId, message: row.message, at: row.at, automatic: row.automatic, resolution: row.resolution, resolvedAt: row.resolved_at, resolvedBy: row.resolved_by };
  const threads = await loadCourierIssueThreads(db, [ends]);
  return {
    reason: row.reason,
    message: row.message,
    at: row.at,
    status: row.status,
    automatic: Boolean(row.automatic),
    awaitingCourier: Boolean(row.awaiting_courier),
    resolution: row.resolution,
    resolvedAt: row.resolved_at,
    messages: threads.get(orderId) ?? courierIssueThread(ends),
  };
}

/** The wait at the door on this order, if the courier started one — at the length it started with. */
export async function readAbsentWait(db: Db, orderId: string): Promise<AbsentWait | null> {
  const { data, error } = await db.from('order_deliveries').select('absent_wait_started_at, absent_wait_min').eq('order_id', orderId).maybeSingle();
  if (error) dbFailure(error);
  const row = data as { absent_wait_started_at: string | null; absent_wait_min: number | null } | null;
  return row?.absent_wait_started_at ? absentWaitFrom(row.absent_wait_started_at, row.absent_wait_min) : null;
}
