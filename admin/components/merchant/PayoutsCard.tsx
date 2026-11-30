'use client';
import { useEffect, useState } from 'react';
import { ArrowRight, Banknote, CheckCircle2, Clock3, ShieldCheck } from 'lucide-react';
import { Text } from '@/components/ui/Text';
import { Skeleton } from '@/components/data/Skeleton';
import { useToast } from '@/components/Toast';
import { PortalSection } from './PortalUi';
import { getMyPayoutStatus, getMyPayouts, startPayoutOnboarding, type PayoutStatus, type PayoutSummary } from '@/lib/api/merchantBilling';
import { failureMessage } from '@/lib/merchantForm';
import { formatCad, formatDate } from '@/lib/format';
import { cn } from '@/lib/cn';
import { intlLocale, t, lazy, useLocale } from '@/lib/i18n';

/**
 * When the shop is paid, how much, and into which account — the web twin of
 * the mobile app's payout card, split in two: the next payment, up front, and
 * the payments already made.
 *
 * The bank account is given on Stripe's own form; this portal never sees it.
 * The two reads are independent: a server that cannot reach Stripe still knows
 * what the shop is owed.
 */

type State = 'unavailable' | 'setup' | 'review' | 'active';

const STATE: Record<State, { label: string; body: string }> = lazy(() => ({
  active: { label: t('portalShop.payouts.state.active.label'), body: t('portalShop.payouts.state.active.body') },
  review: { label: t('portalShop.payouts.state.review.label'), body: t('portalShop.payouts.state.review.body') },
  setup: { label: t('portalShop.payouts.state.setup.label'), body: t('portalShop.payouts.state.setup.body') },
  unavailable: { label: t('portalShop.payouts.state.unavailable.label'), body: t('portalShop.payouts.state.unavailable.body') },
}));

const toState = (status: PayoutStatus): State => (status.payoutsEnabled ? 'active' : status.onboarded ? 'review' : 'setup');

/** `2026-12-04` at noon, so no time zone tips it into a neighbouring day. */
const day = (date: string) => formatDate(`${date.slice(0, 10)}T12:00:00`);
/** « vendredi 4 déc. »: the payout day said the way a person says it. */
const weekdayAndDay = (date: string) =>
  new Intl.DateTimeFormat(intlLocale, { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(`${date.slice(0, 10)}T12:00:00`));

/** Both reads, for the two cards that show them. */
export function usePayouts() {
  const [state, setState] = useState<State | null>(null);
  const [summary, setSummary] = useState<PayoutSummary | null>(null);
  const [summaryFailed, setSummaryFailed] = useState(false);
  useEffect(() => {
    getMyPayoutStatus()
      .then((status) => setState(toState(status)))
      .catch(() => setState('unavailable'));
    getMyPayouts()
      .then(setSummary)
      .catch(() => setSummaryFailed(true));
  }, []);
  return { state, summary, summaryFailed };
}

/** The next payment, large: how much, which Friday, and whether the account it goes to is ready. */
export function NextPayoutCard({ state, summary, summaryFailed }: ReturnType<typeof usePayouts>) {
  useLocale();
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);

  /** Off to Stripe, in this tab: it sends the merchant back here when they are done. */
  async function setUp() {
    setLeaving(true);
    try {
      window.location.href = await startPayoutOnboarding();
    } catch (error) {
      toast('error', failureMessage(error, t('portalShop.payouts.stripeFailed')));
      setLeaving(false);
    }
  }

  const owing = Boolean(summary && summary.pendingCad < 0);

  return (
    <section className="relative flex flex-col justify-between gap-6 overflow-hidden rounded-card bg-gradient-to-br from-forest-600 to-forest-900 p-6 text-white shadow-card">
      <Banknote size={140} strokeWidth={1} className="pointer-events-none absolute -right-6 -top-6 text-white/[0.07]" aria-hidden />
      <div className="relative flex flex-col gap-1">
        <p className="font-sans text-[0.75rem] font-semibold uppercase tracking-[0.1em] text-white/70">{t('portalShop.payouts.nextTitle')}</p>
        {summary ? (
          <>
            <p className={cn('font-display text-[2.5rem] font-extrabold leading-none tabular', owing && 'text-terracotta-200')}>{formatCad(summary.pendingCad)}</p>
            <p className="mt-1 font-sans text-[0.875rem] text-white/85">
              {summary.orderCount > 0
                ? t('portalShop.payouts.nextOnWithOrders', { date: weekdayAndDay(summary.nextPayoutOn), count: summary.orderCount })
                : t('portalShop.payouts.nextOn', { date: weekdayAndDay(summary.nextPayoutOn) })}
            </p>
            {owing && <p className="mt-1 max-w-md font-sans text-[0.75rem] text-white/75">{t('portalShop.payouts.negative')}</p>}
            {!summary.enabled && <p className="mt-1 max-w-md font-sans text-[0.75rem] text-white/75">{t('portalShop.payouts.notOpen')}</p>}
          </>
        ) : summaryFailed ? (
          <p className="font-sans text-[0.875rem] text-white/80">{t('portalShop.payouts.summaryFailed')}</p>
        ) : (
          <Skeleton className="h-14 w-56 rounded-lg bg-white/15" />
        )}
      </div>

      <div className="relative flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/10 px-4 py-3 backdrop-blur-sm">
        {state ? (
          <div className="flex min-w-0 items-start gap-2.5">
            {state === 'active' ? <ShieldCheck size={18} className="mt-0.5 shrink-0" /> : <Clock3 size={18} className="mt-0.5 shrink-0" />}
            <div className="min-w-0">
              <p className="font-sans text-[0.8125rem] font-semibold">{STATE[state].label}</p>
              <p className="font-sans text-[0.75rem] text-white/75">{STATE[state].body}</p>
            </div>
          </div>
        ) : (
          <Skeleton className="h-9 w-64 rounded-lg bg-white/15" />
        )}
        {(state === 'setup' || state === 'review') && (
          <button
            type="button"
            onClick={setUp}
            disabled={leaving}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-white px-4 font-sans text-[0.8125rem] font-semibold text-forest-800 transition-[filter] hover:brightness-95 disabled:opacity-60"
          >
            {leaving ? t('portalShop.payouts.opening') : state === 'setup' ? t('portalShop.payouts.setUp') : t('portalShop.payouts.review')}
            <ArrowRight size={15} />
          </button>
        )}
      </div>
    </section>
  );
}

/** The payments already sent, newest first. */
export function RecentPayouts({ summary }: { summary: PayoutSummary | null }) {
  useLocale();
  return (
    <PortalSection icon={Banknote} title={t('portalShop.payouts.recent')} subtitle={t('portalShop.payouts.intro')} rows>
      {!summary ? (
        <div className="p-5 sm:p-6">
          <Skeleton className="h-24 rounded-lg" />
        </div>
      ) : summary.payouts.length === 0 ? (
        <Text variant="body" tone="muted" className="px-5 py-6 sm:px-6">
          {t('portalShop.payouts.none')}
        </Text>
      ) : (
        summary.payouts.map((payout) => {
          const paid = payout.status === 'paid' && payout.paidAt;
          return (
            <div key={payout.id} className="flex items-center gap-3 px-5 py-3.5 sm:px-6">
              <span
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                  paid ? 'bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200' : 'bg-mustard-50 text-mustard-800 dark:bg-mustard-950 dark:text-mustard-200'
                )}
              >
                {paid ? <CheckCircle2 size={17} /> : <Clock3 size={17} />}
              </span>
              <div className="min-w-0 flex-1">
                <Text variant="body" className="font-semibold">
                  {paid ? day(payout.paidAt!) : t('portalShop.payouts.onItsWay')}
                </Text>
                <Text variant="caption" tone="muted">
                  {t('portalShop.payouts.orders', { count: payout.orderCount })}
                </Text>
              </div>
              <Text variant="body" className="font-semibold tabular">
                {formatCad(payout.amountCad)}
              </Text>
            </div>
          );
        })
      )}
    </PortalSection>
  );
}
