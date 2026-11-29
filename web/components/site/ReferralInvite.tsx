'use client';
import { useEffect, useState } from 'react';
import { Apple, Check, Copy, Gift, Play } from 'lucide-react';
import { Button } from '@/components/ui';
import { referral, stores } from '@/lib/content';

/**
 * A referral code, exactly as the app makes one: `SGB-` and six characters
 * (`referralCodeFor` in `data/loyalty.ts`). Anything else in `?ref=` is not
 * shown. The address is something a stranger can write, and this card prints
 * part of it in Sougouba's voice — so only the one shape a code can have gets
 * through, never free text.
 */
const CODE = /^SGB-[0-9A-Z]{6}$/;

/** Where the code is kept, so it is still here when the visitor comes back on launch day. */
const KEPT = 'sougouba:ref';

/** The code this visit carries: the link's, which is then kept, or the one kept from an earlier visit. */
function invitedWith(): string | null {
  const linked = new URLSearchParams(window.location.search).get('ref')?.trim().toUpperCase();
  try {
    if (linked && CODE.test(linked)) {
      window.localStorage.setItem(KEPT, linked);
      return linked;
    }
    const kept = window.localStorage.getItem(KEPT);
    return kept && CODE.test(kept) ? kept : null;
  } catch {
    // Storage refused (private browsing, blocked site data): the link alone still works.
    return linked && CODE.test(linked) ? linked : null;
  }
}

/**
 * The friend of a customer, arriving on `sougouba.ca/?ref=SGB-XXXXXX`.
 *
 * The app shares that link, and until this card the site did nothing with it:
 * the friend landed on the same page as everyone else, and the code — which
 * has to be typed when creating an account — was left behind in a message
 * they had already closed. This shows the code, lets it be copied, and says
 * where it goes.
 *
 * Rendered by the hero, above everything else in its column, and absent for
 * every other visitor. It is read from the address after the page loads rather
 * than on the server, so the home page stays a static page for everyone.
 *
 * Pre-launch there is no app to send anyone to, so the card asks only that the
 * code be kept; the hero's own button, right under it, is the way to be told
 * on launch day. Once `stores` in `lib/content.ts` has a link, the card offers
 * the download itself.
 */
export function ReferralInvite() {
  const [code, setCode] = useState<string | null>(null);
  const [copy, setCopy] = useState<'idle' | 'done' | 'failed'>('idle');

  useEffect(() => {
    setCode(invitedWith());
  }, []);

  // The confirmation is a moment, not a state: the button goes back to offering the copy.
  useEffect(() => {
    if (copy !== 'done') return;
    const t = setTimeout(() => setCopy('idle'), 2400);
    return () => clearTimeout(t);
  }, [copy]);

  if (!code) return null;

  async function copyCode() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopy('done');
    } catch {
      // No clipboard here (an in-app browser, a refused permission): the code is selectable instead.
      setCopy('failed');
    }
  }

  function dismiss() {
    try {
      window.localStorage.removeItem(KEPT);
    } catch {
      // Nothing was kept, so nothing to forget.
    }
    setCode(null);
  }

  const links = [
    { href: stores.ios, label: referral.storeIos, Icon: Apple },
    { href: stores.android, label: referral.storeAndroid, Icon: Play },
  ].filter((store): store is { href: string; label: string; Icon: typeof Apple } => Boolean(store.href));

  return (
    <aside aria-labelledby="invitation-titre" className="mb-9 max-w-[540px] rounded-card bg-card p-5 text-card-foreground shadow-card sm:p-6">
      <div className="flex items-center gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-mustard-50 text-mustard-800 dark:bg-mustard-950 dark:text-mustard-200">
          <Gift size={19} strokeWidth={2} aria-hidden />
        </span>
        {/* Not a heading: the page's own title comes after this card, and must stay its first. */}
        <p id="invitation-titre" className="min-w-0 flex-1 font-display text-[1.125rem] font-semibold leading-tight text-foreground">
          {referral.title}
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="-my-2 shrink-0 py-2 font-sans text-[0.8125rem] text-muted-foreground underline-offset-4 hover:underline"
        >
          {referral.dismiss}
        </button>
      </div>
      {/* Under the row rather than beside the icon: on a phone the indent cost a third of the line. */}
      <p className="mt-3.5 font-sans text-[0.9375rem] leading-[1.6] text-muted-foreground">
        {links.length > 0 ? referral.bodyLive : referral.bodySoon}
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {/* A coupon's dashed edge: this is the one thing on the card to take away. `select-all` so one tap selects it whole. */}
        <span
          translate="no"
          aria-label={`${referral.codeLabel} : ${code}`}
          className="inline-flex h-12 select-all items-center rounded-md border-[1.5px] border-dashed border-mustard-500 bg-mustard-50 px-4 font-display text-[1.25rem] font-bold tracking-[0.08em] text-mustard-950 dark:border-mustard-500/70 dark:bg-mustard-950 dark:text-mustard-100"
        >
          {code}
        </span>
        <Button type="button" variant="primary" onClick={copyCode} className="h-12">
          {copy === 'done' ? <Check size={17} strokeWidth={2.6} aria-hidden /> : <Copy size={17} strokeWidth={2} aria-hidden />}
          {copy === 'done' ? referral.copied : referral.copy}
        </Button>
      </div>

      {/* Said to a screen reader too: the button's own label changing is not announced everywhere. */}
      <p aria-live="polite" className="font-sans text-[0.8125rem] text-muted-foreground">
        {copy === 'failed' ? <span className="mt-3 block">{referral.copyFailed}</span> : null}
        {copy === 'done' ? <span className="sr-only">{referral.copied}</span> : null}
      </p>

      {links.length > 0 ? (
        <div className="mt-5 flex flex-wrap gap-3">
          {links.map(({ href, label, Icon }) => (
            <Button key={href} href={href} variant="outline" size="sm" className="h-12">
              <Icon size={17} strokeWidth={2} aria-hidden />
              {label}
            </Button>
          ))}
        </div>
      ) : null}
    </aside>
  );
}
