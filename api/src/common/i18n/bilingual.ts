/**
 * What the API says to a person, in the two languages the product speaks.
 *
 * A refusal used to be written once, in whichever language its author was
 * thinking in that day: about half in French, half in English. The app showed
 * it as received, so an English courier read « Votre assurance est échue » and
 * a French shopper read "This offer has expired".
 *
 * Now a sentence is written **where it is thrown, in both languages**, and the
 * answer goes out in the one the caller asked for (`Accept-Language`, which the
 * app and the back office set to the language they are showing — see
 * `HttpExceptionFilter`). Kept beside the code rather than in a catalogue of
 * keys on purpose: a refusal is read together with the condition that causes
 * it, and half of them carry a name, a status or an amount that only that line
 * of code has in hand.
 *
 * `i18n.spec.ts` reads the source and fails on a sentence written in one
 * language only.
 */
export type Locale = 'fr' | 'en';

/** French is the product's language of record: what a caller who asks for nothing gets, and what the logs say. */
export const DEFAULT_LOCALE: Locale = 'fr';

/**
 * A sentence in both languages, in the shape an `HttpException` takes.
 *
 * `message` is the French, so `error.message` — in a log, in a test — stays one
 * readable sentence. Spread it to add a code a client acts on:
 * `{ ...both('Stock insuffisant', 'Not enough stock'), code: 'out_of_stock' }`.
 */
export interface Bilingual {
  message: string;
  en: string;
}

export function both(fr: string, en: string): Bilingual {
  return { message: fr, en };
}

/** The French of a sentence, or its English. */
export function sentenceIn(sentence: Bilingual, locale: Locale): string {
  return locale === 'en' ? sentence.en : sentence.message;
}

/**
 * U+001F, the "unit separator": made for exactly this, never typed, never in a
 * name or an address, and stripped by nothing on the way through zod.
 */
const BETWEEN = '\u001f';

/**
 * A sentence in both languages where only a string will do — a zod message.
 *
 * `ZodValidationPipe` takes it apart again before anything is answered, and the
 * filter does the same for any that reached it by another road, so the
 * separator never leaves the server.
 */
export function bothText(fr: string, en: string): string {
  return `${fr}${BETWEEN}${en}`;
}

/** One language out of a `bothText`; a plain string is returned as it is. */
export function textIn(text: string, locale: Locale): string {
  const at = text.indexOf(BETWEEN);
  if (at === -1) return text;
  return locale === 'en' ? text.slice(at + 1) : text.slice(0, at);
}

/**
 * The language a request asks for, from its `Accept-Language`.
 *
 * `en-CA,en;q=0.9,fr;q=0.8` is English; anything that names neither language,
 * and no header at all, is French. The app and the back office send the one
 * language they are showing, so the list form only matters for a browser or a
 * script calling the API directly.
 */
export function localeOf(header: string | string[] | undefined): Locale {
  const raw = Array.isArray(header) ? header.join(',') : header;
  if (!raw) return DEFAULT_LOCALE;
  let best: { locale: Locale; weight: number } | null = null;
  for (const part of raw.split(',')) {
    const [tag, ...params] = part.trim().split(';');
    const language = tag.trim().toLowerCase().split('-')[0];
    if (language !== 'fr' && language !== 'en') continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    const weight = q === undefined ? 1 : Number(q.slice(2));
    if (!Number.isFinite(weight) || weight <= 0) continue;
    // Strictly greater: of two languages wanted equally, the one named first wins.
    if (best === null || weight > best.weight) best = { locale: language, weight };
  }
  return best?.locale ?? DEFAULT_LOCALE;
}
