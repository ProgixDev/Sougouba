'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Volume2, VolumeX } from 'lucide-react';
import { useToast } from '@/components/Toast';
import { getOrdersPulse } from '@/lib/api/merchantOrders';
import {
  ORDERS_CHANGED,
  orderSoundOn,
  playOrderChime,
  setOrderSound,
  showWaitingInTitle,
  unlockOrderSound,
} from '@/lib/orderAlerts';
import { LIVE_REFRESH_MS } from '@/lib/useLiveRefresh';
import { t, useLocale } from '@/lib/i18n';

/**
 * Watches for orders the shop has not answered, on every page of the portal.
 *
 * The count on the Orders entry used to be read once per page visited: "a
 * convenience count, not a live feed". But an order nobody answers is
 * cancelled after ten minutes, and a merchant editing a product had no way to
 * know one had come in. So this asks every few seconds — the queue's pulse,
 * one cheap read on the server — and when a *newer* order than any seen
 * before is waiting, says so: a chime, a message, and the count on the
 * browser tab.
 *
 * It is also the one clock for the portal's order pages. When the pulse's
 * signature moves — an order arrived, left the queue, or moved a step — it
 * fires `ORDERS_CHANGED`, and the lists read again then rather than each
 * asking for themselves.
 *
 * It keeps asking while the tab is hidden, unlike the pages' own refresh: the
 * merchant looking at another tab is exactly who the chime is for. (Browsers
 * slow a hidden tab's timers to about one a minute; late, not lost.)
 *
 * Nothing is announced for what was already waiting when the portal opened —
 * the badge shows it. And an order leaving the queue (accepted, cancelled) is
 * not news: only one placed later than the latest seen is.
 *
 * Renders nothing. `onCount` hands the frame the number for its badges.
 */
export function NewOrderWatch({ onCount }: { onCount: (waiting: number) => void }) {
  useLocale();
  const toast = useToast();
  const pathname = usePathname();
  /** The latest order time seen waiting; null until the first read, which only sets it. */
  const latestSeen = useRef<number | null>(null);
  const lastSignature = useRef<string | null>(null);
  const report = useRef(onCount);
  report.current = onCount;
  const say = useRef(toast);
  say.current = toast;

  const check = useCallback(async () => {
    let pulse;
    try {
      pulse = await getOrdersPulse();
    } catch {
      // A badge and a chime are conveniences; a failed read must not take the portal down, and the next one tries again.
      return;
    }
    report.current(pulse.waiting);
    showWaitingInTitle(pulse.waiting);

    const newest = pulse.newestWaitingAt ? new Date(pulse.newestWaitingAt).getTime() : 0;
    const first = latestSeen.current === null;
    const arrived = !first && newest > (latestSeen.current as number);
    latestSeen.current = Math.max(latestSeen.current ?? 0, newest);

    if (arrived) {
      if (orderSoundOn()) playOrderChime();
      say.current('info', t('portal.orders.live.newOrder'));
    }
    // The queue moved — one more, one answered, one a step further — and the lists read again.
    if (!first && pulse.signature !== lastSignature.current) window.dispatchEvent(new Event(ORDERS_CHANGED));
    lastSignature.current = pulse.signature;
  }, []);

  // On every page visited, as before — an order accepted on its own page is off the badge at once — and then on the clock.
  useEffect(() => {
    void check();
  }, [check, pathname]);
  useEffect(() => {
    const timer = setInterval(() => void check(), LIVE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [check]);

  // The first touch anywhere is what lets the browser play the chime later.
  useEffect(() => {
    const unlock = () => unlockOrderSound();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  return null;
}

/**
 * The chime, on or off — kept per browser, because the computer on the counter
 * and the laptop at home want different answers. Turning it on plays it once:
 * the merchant hears what they are agreeing to, and that click is also what
 * lets the browser play it from then on.
 */
export function OrderSoundToggle() {
  useLocale();
  // Read after mount: the server render has no storage to ask, and must match the first client one.
  const [on, setOn] = useState(true);
  useEffect(() => setOn(orderSoundOn()), []);

  const label = on ? t('portal.orders.live.soundOn') : t('portal.orders.live.soundOff');
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={() => {
        const next = !on;
        setOn(next);
        setOrderSound(next);
        if (next) {
          unlockOrderSound();
          // A beat later: a context that was just allowed to start is not running yet.
          setTimeout(() => playOrderChime(), 120);
        }
      }}
      className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-muted"
    >
      {on ? <Volume2 size={17} strokeWidth={2} /> : <VolumeX size={17} strokeWidth={2} className="text-muted-foreground" />}
    </button>
  );
}
