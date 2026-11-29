import { createHash } from 'node:crypto';

/** An order still in progress, as the pulse reads it: the three columns it needs and no more. */
export interface PulseRow {
  id: string;
  status: string;
  created_at: string;
}

/**
 * Whether a shop's order queue has moved, in a few bytes.
 *
 * A merchant's screens ask for this every few seconds while they are open
 * (`hooks/useLiveRefresh.ts` in the app, `NewOrderWatch` in the portal). They
 * used to ask for the order list itself, which is ten database reads for an
 * answer that is, nearly every time, "nothing changed". This is one read; the
 * list is fetched only when `signature` is no longer the one the screen holds.
 */
export interface OrdersPulse {
  /** Orders placed and not yet answered by the shop — the count on the badge. */
  waiting: number;
  /** When the newest of those was placed; null when none waits. A later value than any seen is a new order. */
  newestWaitingAt: string | null;
  /** Orders in progress: every one that is neither delivered nor cancelled. */
  active: number;
  /**
   * Changes whenever an order joins the queue, leaves it, or moves a step —
   * and at no other time. Opaque: compare it, do not read it.
   */
  signature: string;
}

/** `pending` is an order the shop has not accepted or declined yet. */
const WAITING = 'pending';

export function ordersPulse(rows: PulseRow[]): OrdersPulse {
  const waiting = rows.filter((row) => row.status === WAITING);
  const newest = waiting.reduce<string | null>(
    (latest, row) => (latest === null || new Date(row.created_at).getTime() > new Date(latest).getTime() ? row.created_at : latest),
    null
  );
  // Sorted, so the order the database happened to return the rows in is not a change.
  const queue = rows
    .map((row) => `${row.id}:${row.status}`)
    .sort()
    .join(',');
  return {
    waiting: waiting.length,
    newestWaitingAt: newest,
    active: rows.length,
    signature: createHash('sha1').update(queue).digest('hex').slice(0, 16),
  };
}
