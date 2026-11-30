'use client';
import { useEffect, useState } from 'react';
import { Hourglass, Wallet } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { getPayoutBalance, type MerchantsOwed, type PayoutBalance } from '@/lib/api/payouts';
import { formatCad } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import { PayoutsSwitch } from './PayoutsSwitch';

/**
 * The top of both payout pages: the couriers / shops switch, the Stripe balance
 * beside it, and — only when someone is waiting on that balance — one line
 * saying who.
 *
 * Payouts draw on the platform's *available* balance, and card payments only
 * become available days after they are made, so a run can find too little;
 * Stripe then refuses what it does not cover, and those go out again on their
 * own as money arrives (`PayoutRetryService` in the API). The balance is one
 * figure and one status — enough to see a shortfall coming without reading.
 *
 * `refreshKey` reads the balance again — after a run the page has just launched.
 */
export function PayoutsBar({
  current,
  couriersOwedCad,
  merchantsOwed,
  refreshKey = 0,
}: {
  current: 'couriers' | 'merchants';
  couriersOwedCad?: number | null;
  merchantsOwed?: MerchantsOwed | null;
  refreshKey?: number;
}) {
  useLocale();
  const [balance, setBalance] = useState<PayoutBalance | null>(null);

  useEffect(() => {
    let active = true;
    getPayoutBalance()
      .then((b) => active && setBalance(b))
      .catch(() => active && setBalance(null));
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const shown = balance && balance.configured && balance.availableCad !== null ? balance : null;
  const waiting = shown
    ? [
        ...shown.refused.shops.map((s) => `${s.name} (${formatCad(s.amountCad)})`),
        ...(shown.refused.couriers > 0
          ? [`${t('payouts.balance.waitingCouriers', { count: shown.refused.couriers })} (${formatCad(shown.refused.couriersCad)})`]
          : []),
      ]
    : [];

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-stretch">
        <div className="min-w-0 xl:flex-1">
          <PayoutsSwitch current={current} couriersOwedCad={couriersOwedCad} merchantsOwed={merchantsOwed} />
        </div>
        {shown && <BalanceBlock balance={shown} />}
      </div>
      {waiting.length > 0 && (
        <div className="flex items-center gap-2 rounded-xl bg-mustard-50 px-3.5 py-2 font-sans text-[0.8125rem] text-mustard-900 dark:bg-mustard-950/60 dark:text-mustard-100">
          <Hourglass size={14} className="shrink-0" />
          <span className="min-w-0 truncate">{t('payouts.balance.waiting', { who: waiting.join(', ') })}</span>
        </div>
      )}
    </div>
  );
}

/** The balance in one figure, and whether it covers what is due — the shortfall in red when not. */
function BalanceBlock({ balance }: { balance: PayoutBalance }) {
  useLocale();
  const short = (balance.shortCad ?? 0) > 0;
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-card px-4 py-3 shadow-card xl:min-w-[21rem]">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200">
        <Wallet size={17} />
      </span>
      <div className="min-w-0 flex-1">
        <span className="block font-sans text-[0.75rem] text-muted-foreground">{t('payouts.balance.title')}</span>
        <span className="block font-sans text-[1rem] font-bold tabular">{formatCad(balance.availableCad ?? 0)}</span>
      </div>
      <div className="flex flex-col items-end gap-1">
        <Badge tone={short ? 'destructive' : 'success'}>
          {short ? t('payouts.balance.short', { amount: formatCad(balance.shortCad ?? 0) }) : t('payouts.balance.covers')}
        </Badge>
        {(balance.pendingCad ?? 0) > 0 && (
          <span title={t('payouts.balance.pendingHint')} className="font-sans text-[0.6875rem] tabular text-muted-foreground">
            {t('payouts.balance.pending', { amount: formatCad(balance.pendingCad ?? 0) })}
          </span>
        )}
      </div>
    </div>
  );
}
