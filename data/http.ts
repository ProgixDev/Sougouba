import { currentLocale, t } from '../lib/i18n';
import { currentAccessToken, knownAccessToken } from '../lib/supabase';

/**
 * The one place this app talks to the Sougouba API.
 *
 * Every `data/api/*` module goes through here, so the things that must be true
 * of every request — the bearer token, the base URL, French error messages, a
 * timeout — are true once rather than nine times.
 *
 * ── The error contract ──────────────────────────────────────────────────────
 *
 * The API answers failures as `{ statusCode, error, message, path, timestamp }`
 * (see its `HttpExceptionFilter`). `message` is written for a human and is
 * already in French where the rule is a business one — "Ce code promo a atteint
 * sa limite", "NIP incorrect" — so it is surfaced as-is rather than replaced
 * with something vaguer. Anything without a usable `message` gets a generic
 * French fallback, because an English stack-shaped string in a French app is
 * worse than "réessayez".
 */

const BASE_URL = process.env.EXPO_PUBLIC_API_URL;

if (!BASE_URL) {
  throw new Error('EXPO_PUBLIC_API_URL must be set. See .env.example.');
}

/** Long enough for a cold serverless start, short enough that a dead network is not a spinner forever. */
const TIMEOUT_MS = 15_000;

/**
 * An absolute URL on the API, for the one kind of caller that is not `api()`:
 * something outside the app that has to be handed a link — the system browser
 * opening a receipt. Everything the app itself fetches still goes through `api()`.
 */
export function apiUrl(path: string): string {
  return `${BASE_URL}${path}`;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /**
     * The API's own machine-readable code when it sent one (`out_of_stock`),
     * else the status's name (`CONFLICT`).
     */
    readonly code?: string,
    /** What the code is about — for `out_of_stock`, the product and how many are left. */
    readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** The shape a screen usually branches on: "this is mine to fix" vs "this is broken". */
  get isClientError(): boolean {
    return this.status >= 400 && this.status < 500;
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /**
   * A genuinely public read: do not wait for the session before sending. The
   * token still goes along when it is already in hand — see `knownAccessToken`
   * for why a public request is better off saying whose it is.
   */
  anonymous?: boolean;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Override `TIMEOUT_MS` for a call whose server side is known to be slow (e.g. one that sends mail). */
  timeoutMs?: number;
};

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const { method = 'GET', body, anonymous = false, query, timeoutMs = TIMEOUT_MS } = options;

  const url = new URL(`${BASE_URL}${path}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      // `undefined` and `null` mean "not asked for", not "asked for nothing" —
      // sending `?status=undefined` would filter on the literal string.
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }

  // The language the app is showing — not the phone's, which iOS would send by
  // itself. The API answers a refusal in it (`api/src/common/i18n/bilingual.ts`).
  const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': currentLocale() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  // No token is not an error in either case: signed-out browsing is a real
  // state and the API answers 401 itself for anything that needs identity.
  const token = anonymous ? knownAccessToken() : await currentAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    // Aborts and DNS/offline failures land here alike, and read alike to a
    // user: the request did not happen.
    // Read the signal, not the error: expo/fetch rejects an abort with
    // FetchRequestCanceledException, not a DOMException named `AbortError`.
    const aborted = controller.signal.aborted;
    throw new ApiError(
      0,
      t(aborted ? 'common.network.timeout' : 'common.network.unreachable')
    );
  } finally {
    clearTimeout(timeout);
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  const payload = text ? safeJson(text) : null;

  if (!response.ok) {
    const message =
      (payload && typeof payload === 'object' && typeof (payload as any).message === 'string'
        ? (payload as any).message
        : null) ?? genericMessageFor(response.status);
    const details = (payload as any)?.details;
    throw new ApiError(
      response.status,
      message,
      (payload as any)?.code ?? (payload as any)?.error,
      details && typeof details === 'object' ? details : undefined
    );
  }

  return payload as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // A proxy or a tunnel returning HTML is the usual cause. Keeping the raw
    // text out of the thrown message on purpose — an HTML page in a toast tells
    // a user nothing and can carry markup.
    return null;
  }
}

/** In the app's language — the sentences live in `common.network`. Called as a request fails, never at import. */
function genericMessageFor(status: number): string {
  if (status === 401) return t('common.network.sessionExpired');
  if (status === 403) return t('common.network.forbidden');
  if (status === 404) return t('common.network.notFound');
  if (status === 409) return t('common.network.conflict');
  if (status >= 500) return t('common.network.server');
  return t('common.network.failed');
}

/** `Page<T>` as the API's list endpoints return it. */
export type Page<T> = { items: T[]; total: number; limit: number; offset: number };
