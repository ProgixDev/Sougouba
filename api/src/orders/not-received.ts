import type { Db } from '../db/client.js';

/**
 * When a customer may say an order in delivery has not arrived (migration 0087).
 *
 * Not before the delivery is late — « not yet » must not be reported as
 * « never » — and late by the same delay after which the courier is reminded:
 * the customer is not asked to wait longer than the platform itself does
 * before finding the delivery slow. With that step off it is the team's
 * delay, and with both off ten minutes, so the customer is never without it.
 *
 * One rule, read by the order the customer is shown (when the button appears)
 * and by the route behind the button (which refuses before then).
 */
export const NOT_RECEIVED_AFTER_MIN = 10;

/** The delay, from the platform's settings row — or the default against one that has no late-delivery delays. */
export function notReceivedDelayOf(settings: Record<string, unknown> | null | undefined): number {
  for (const key of ['delivery_late_remind_min', 'delivery_late_alert_min']) {
    const minutes = Number(settings?.[key] ?? Number.NaN);
    if (Number.isFinite(minutes) && minutes > 0) return minutes;
  }
  return NOT_RECEIVED_AFTER_MIN;
}

export async function notReceivedDelayMin(db: Db): Promise<number> {
  const { data } = await db.from('platform_settings').select('*').eq('id', 1).maybeSingle();
  return notReceivedDelayOf(data as Record<string, unknown> | null);
}

/** The estimated arrival: the pickup, plus the travel time worked out when the courier accepted. */
export function deliveryDueAt(pickedUpAt: string, dropoffEtaMin: number | string | null | undefined): Date {
  return new Date(Date.parse(pickedUpAt) + Number(dropoffEtaMin ?? 0) * 60_000);
}

/** The moment from which the customer may report it. */
export function notReceivedFrom(pickedUpAt: string, dropoffEtaMin: number | string | null | undefined, delayMin: number): Date {
  return new Date(deliveryDueAt(pickedUpAt, dropoffEtaMin).getTime() + delayMin * 60_000);
}
