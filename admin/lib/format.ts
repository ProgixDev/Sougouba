import { intlLocale, t } from './i18n';

/**
 * A formatter in the language in force, built on first use and kept — one per
 * language and kind. Read at call time, not when this file loads, so a switch
 * of language (`lib/i18n`) reformats everything on the next render.
 */
const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
function formatter<T extends Intl.NumberFormat | Intl.DateTimeFormat>(kind: string, make: (language: string) => T): T {
  const key = `${intlLocale}:${kind}`;
  let found = formatters.get(key) as T | undefined;
  if (!found) {
    found = make(intlLocale);
    formatters.set(key, found);
  }
  return found;
}

export function formatCad(value: number): string {
  return formatter('cad', (l) => new Intl.NumberFormat(l, { style: 'currency', currency: 'CAD' })).format(value);
}

export function formatCompact(value: number): string {
  return formatter('compact', (l) => new Intl.NumberFormat(l, { notation: 'compact', maximumFractionDigits: 1 })).format(value);
}

/** A count with the language's own thousands separator: « 12 480 » / "12,480". */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return options ? new Intl.NumberFormat(intlLocale, options).format(value) : formatter('number', (l) => new Intl.NumberFormat(l)).format(value);
}

export function formatDate(iso: string): string {
  return formatter('date', (l) => new Intl.DateTimeFormat(l, { day: 'numeric', month: 'short', year: 'numeric' })).format(new Date(iso));
}

/**
 * The last day of a shop's free period. The period ends at midnight, so the
 * instant it ends belongs to the day after its last free one: printing it as
 * is would promise a shop a day it does not have.
 */
export function lastFreeDay(freeUntil: string): string {
  return formatDate(new Date(new Date(freeUntil).getTime() - 1).toISOString());
}

/** The name of a weekday — 0 Sunday … 6 Saturday — as the language writes it mid-sentence: « vendredi », "Friday". */
export function weekdayName(day: number): string {
  // 4 January 2026 was a Sunday.
  return formatter('weekday', (l) => new Intl.DateTimeFormat(l, { weekday: 'long', timeZone: 'UTC' })).format(
    new Date(Date.UTC(2026, 0, 4 + day))
  );
}

/** A wall-clock `HH:MM` as the language writes it: « 03:00 », "3:00 a.m.". */
export function formatClock(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return formatter('clock', (l) => new Intl.DateTimeFormat(l, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })).format(
    new Date(Date.UTC(2026, 0, 4, h, m))
  );
}

/** The Canadian zones, by the city a reader knows them by. */
const ZONE_CITIES: Record<string, string> = {
  'America/Montreal': 'Montréal',
  'America/Toronto': 'Toronto',
  'America/Halifax': 'Halifax',
  'America/St_Johns': 'St. John’s',
  'America/Winnipeg': 'Winnipeg',
  'America/Regina': 'Regina',
  'America/Edmonton': 'Edmonton',
  'America/Vancouver': 'Vancouver',
};

/**
 * A time zone as a reader names it, with its offset today: « Montréal (UTC−5) »,
 * "Africa/Algiers (GMT+1)". The bare name for a zone this browser does not know.
 */
export function timeZoneLabel(timeZone: string): string {
  const name = ZONE_CITIES[timeZone] ?? timeZone.replace(/_/g, ' ');
  try {
    const offset = new Intl.DateTimeFormat(intlLocale, { timeZone, timeZoneName: 'shortOffset' })
      .formatToParts(new Date())
      .find((part) => part.type === 'timeZoneName')?.value;
    return offset ? `${name} (${offset})` : name;
  } catch {
    return name;
  }
}

/** A `yyyy-mm-dd` day with its weekday: « vendredi 4 décembre ». */
export function formatWeekdayDate(day: string): string {
  return formatter('weekdayDate', (l) => new Intl.DateTimeFormat(l, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })).format(
    new Date(`${day}T12:00:00Z`)
  );
}

export function formatDateTime(iso: string): string {
  return formatter(
    'dateTime',
    (l) => new Intl.DateTimeFormat(l, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  ).format(new Date(iso));
}

/** `0.12` → « 12 % » / "12%": the space before the sign is French, and `Intl` knows it. */
export function formatPercent(value: number, fractionDigits = 0): string {
  return new Intl.NumberFormat(intlLocale, {
    style: 'percent',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

export function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return t('common.time.now');
  if (mins < 60) return t('common.time.minutesAgo', { count: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t('common.time.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  return t('common.time.daysAgo', { count: days });
}
