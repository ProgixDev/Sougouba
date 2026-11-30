'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bike, Store, type LucideIcon } from 'lucide-react';
import { getMerchantsOwed, getPayoutInsights, type MerchantsOwed } from '@/lib/api/payouts';
import { formatCad } from '@/lib/format';
import { cn } from '@/lib/cn';
import { t, useLocale } from '@/lib/i18n';

/**
 * The two sides of « Virements », at the top of both pages: the couriers and
 * the shops, each with what it is owed right now — so whichever page is open,
 * the other one's money is in sight and one click away.
 *
 * Each page passes what it reads itself — `null` while that is on its way —
 * and the switch reads only the side it was not given.
 */
export function PayoutsSwitch({
  current,
  couriersOwedCad,
  merchantsOwed,
}: {
  current: 'couriers' | 'merchants';
  couriersOwedCad?: number | null;
  merchantsOwed?: MerchantsOwed | null;
}) {
  useLocale();
  const [couriers, setCouriers] = useState<number | null>(couriersOwedCad ?? null);
  const [merchants, setMerchants] = useState<MerchantsOwed | null>(merchantsOwed ?? null);
  // A side that could not be read says so with a dash, rather than waiting for ever.
  const [unread, setUnread] = useState({ couriers: false, merchants: false });

  useEffect(() => {
    if (couriersOwedCad === undefined)
      getPayoutInsights()
        .then((i) => setCouriers(i.owedCad))
        .catch(() => setUnread((u) => ({ ...u, couriers: true })));
    else if (couriersOwedCad !== null) setCouriers(couriersOwedCad);
  }, [couriersOwedCad]);

  useEffect(() => {
    if (merchantsOwed) setMerchants(merchantsOwed);
    else if (merchantsOwed === undefined)
      getMerchantsOwed()
        .then(setMerchants)
        .catch(() => setUnread((u) => ({ ...u, merchants: true })));
  }, [merchantsOwed]);

  const shopsOwed = merchants ? merchants.shops.reduce((sum, s) => sum + Math.max(s.pendingCad, 0), 0) : null;

  return (
    <nav aria-label={t('payouts.switch.label')} className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1 sm:max-w-2xl">
      <Side
        href="/payouts"
        active={current === 'couriers'}
        icon={Bike}
        tint="bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200"
        label={t('payouts.switch.couriers')}
        hint={couriers === null ? (unread.couriers ? '—' : '…') : t('payouts.switch.owed', { amount: formatCad(couriers) })}
      />
      <Side
        href="/payouts/merchants"
        active={current === 'merchants'}
        icon={Store}
        tint="bg-terracotta-50 text-terracotta-700 dark:bg-terracotta-950 dark:text-terracotta-200"
        label={t('payouts.switch.merchants')}
        hint={
          !merchants
            ? unread.merchants
              ? '—'
              : '…'
            : !merchants.enabled
              ? t('payouts.switch.notOpen')
              : t('payouts.switch.owed', { amount: formatCad(shopsOwed ?? 0) })
        }
      />
    </nav>
  );
}

function Side({
  href,
  active,
  icon: Icon,
  tint,
  label,
  hint,
}: {
  href: string;
  active: boolean;
  icon: LucideIcon;
  tint: string;
  label: string;
  hint: string;
}) {
  useLocale();
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 transition-colors sm:px-4 sm:py-3',
        active ? 'bg-card shadow-card' : 'text-muted-foreground hover:bg-card/60 hover:text-foreground'
      )}
    >
      <span className={cn('hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:flex', active ? tint : 'bg-card/70')}>
        <Icon size={17} strokeWidth={2} />
      </span>
      <span className="min-w-0">
        <span className={cn('block truncate font-sans text-[0.875rem] font-semibold', active && 'text-foreground')}>{label}</span>
        <span className="block truncate font-sans text-[0.75rem] tabular text-muted-foreground">{hint}</span>
      </span>
    </Link>
  );
}
