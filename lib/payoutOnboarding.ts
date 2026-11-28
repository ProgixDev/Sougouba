import type { WebBrowserAuthSessionResult } from 'expo-web-browser';

/**
 * Gaps between re-reads once Stripe's form is finished — about thirty seconds
 * in all. Measured on a test account (2026-11-28): Stripe marked it able to
 * receive transfers sixteen seconds after the form's last step.
 */
const RECHECK_DELAYS_MS = [2000, 3000, 3000, 4000, 4000, 5000, 5000, 6000];

/**
 * Whether Stripe itself sent the browser back from the end of its form, rather
 * than the person closing it part-way.
 *
 * The API's return route says which: it forwards to the app with `state=done`,
 * or `state=refresh` for a link that expired (`ConnectReturnController`). A
 * browser closed by hand comes back as `cancel` or `dismiss`, with no URL.
 */
export function finishedStripeForm(result: WebBrowserAuthSessionResult): boolean {
  return result.type === 'success' && /[?&]state=done(&|$)/.test(result.url);
}

/**
 * Ask again, at widening intervals, until the answer is no longer `stale`.
 *
 * For the moments after Stripe's onboarding form closes. Stripe takes some
 * seconds to take in what it was just handed, and asked straight away it still
 * describes the account as it was before — "nothing submitted". Asked once and
 * believed, that left the screen offering to start a form the person had just
 * finished.
 *
 * Returns the last answer, which is still `stale` if Stripe never moved: the
 * form really was left incomplete, or Stripe is slower than this is willing to
 * wait, and the next visit to the screen asks afresh either way.
 */
export async function askUntilChanged<S>(
  ask: () => Promise<S>,
  stale: S,
  cancelled: () => boolean,
  delays: readonly number[] = RECHECK_DELAYS_MS
): Promise<S> {
  let answer = stale;
  for (const delay of delays) {
    if (cancelled()) break;
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (cancelled()) break;
    answer = await ask();
    if (answer !== stale) break;
  }
  return answer;
}
