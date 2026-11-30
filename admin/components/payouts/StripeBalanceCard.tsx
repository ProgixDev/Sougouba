'use client';
import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, Hourglass, Wallet } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { getPayoutBalance, type PayoutBalance } from '@/lib/api/payouts';
import { cn } from '@/lib/cn';
import { formatCad } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';

/**
 * What is in Stripe beside what the next runs will take out of it.
 *
 * Payouts draw on the platform's *available* balance, and card payments only
 * become available days after they are made: a run can find too little, and
 * Stripe then refuses the transfers it does not cover. This card shows the
 * shortfall before the run meets it — and, once it has, who is waiting on the
 * balance. Those go out again on their own (`PayoutRetryService` in the API).
 *
 * `refreshKey` reloads it — after a run the page has just launched.
 */
export function StripeBalanceCard({ refreshKey = 0 }: { refreshKey?: number }) {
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

  if (!balance || !balance.configured || balance.availableCad === null) return null;

  const short = (balance.shortCad ?? 0) > 0;
  const waiting = balance.refused.couriers > 0 || balance.refused.shops.length > 0;

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200">
            <Wallet size={18} />
          </span>
          <div>
            <Text variant="label" tone="muted">
              {t('payouts.balance.title')} · {t('payouts.balance.available')}
            </Text>
            <p className="font-display text-[1.5rem] font-extrabold leading-tight tabular">{formatCad(balance.availableCad)}</p>
          </div>
        </div>
        <div>
          <Text variant="label" tone="muted">
            {t('payouts.balance.due')}
          </Text>
          <p className="font-display text-[1.5rem] font-extrabold leading-tight tabular">{formatCad(balance.dueCad)}</p>
          <Text variant="caption" tone="muted">
            {t('payouts.balance.dueSplit', { couriers: formatCad(balance.couriersDueCad), shops: formatCad(balance.shopsDueCad) })}
          </Text>
        </div>
      </div>

      <div
        className={cn(
          'flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 font-sans text-[0.8125rem]',
          short ? 'bg-destructive/10 text-destructive' : 'bg-forest-50 text-forest-800 dark:bg-forest-950/60 dark:text-forest-100'
        )}
      >
        {short ? <CircleAlert size={16} className="mt-px shrink-0" /> : <CircleCheck size={16} className="mt-px shrink-0" />}
        <span>{short ? t('payouts.balance.short', { amount: formatCad(balance.shortCad ?? 0) }) : t('payouts.balance.enough')}</span>
      </div>

      {(balance.pendingCad ?? 0) > 0 && (
        <Text variant="caption" tone="muted">
          {t('payouts.balance.pending', { amount: formatCad(balance.pendingCad ?? 0) })}
        </Text>
      )}

      {waiting && (
        <div className="flex flex-col gap-1.5 border-t border-border pt-3.5">
          <div className="flex items-center gap-2">
            <Hourglass size={15} className="text-mustard-600" />
            <Text variant="body" className="font-semibold">
              {t('payouts.balance.waiting')}
            </Text>
          </div>
          <ul className="flex flex-col gap-1 font-sans text-[0.8125rem]">
            {balance.refused.shops.map((shop) => (
              <li key={shop.name} className="flex justify-between gap-4">
                <span>{shop.name}</span>
                <span className="tabular font-semibold">{formatCad(shop.amountCad)}</span>
              </li>
            ))}
            {balance.refused.couriers > 0 && (
              <li className="flex justify-between gap-4">
                <span>{t('payouts.balance.waitingCouriers', { count: balance.refused.couriers })}</span>
                <span className="tabular font-semibold">{formatCad(balance.refused.couriersCad)}</span>
              </li>
            )}
          </ul>
          <Text variant="caption" tone="muted">
            {t('payouts.balance.waitingNote')}
          </Text>
        </div>
      )}
    </Card>
  );
}
