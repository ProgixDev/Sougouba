'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, Clock, Hourglass, Info, Store, TriangleAlert, Truck, type LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import type { LateDelivery, LatePickup, StalledOrder, UnansweredOrder } from '@/lib/api/orders';
import { cn } from '@/lib/cn';
import { formatCad } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';

/**
 * The orders that are stuck, on top of the orders page: packed and nobody
 * carrying them, picked up and not arriving, a courier who accepted and never
 * came, a shop that never answered.
 *
 * One card, the four kinds as tabs, rather than a red card per kind: three
 * stacked alarms pushed the page itself below the fold, and every row read the
 * same whatever its age. A row is one order, in columns, its wait in a badge —
 * red past a day, amber before — and only the first few show until asked.
 */

type Kind = 'waiting' | 'lateDeliveries' | 'latePickups' | 'unanswered';

/** Most urgent first: food that is packed and going cold, then food that left and has not arrived. */
const KINDS: Kind[] = ['waiting', 'lateDeliveries', 'latePickups', 'unanswered'];

const KIND_ICON: Record<Kind, LucideIcon> = { waiting: Truck, lateDeliveries: Hourglass, latePickups: Clock, unanswered: Store };

/** The kinds whose row names the courier and counts lateness, not a customer and a wait. */
const ABOUT_A_COURIER: Kind[] = ['lateDeliveries', 'latePickups'];

/** Rows shown before "show all": enough to act on, few enough to keep the page in view. */
const PREVIEW_ROWS = 5;

const DAY_MIN = 24 * 60;

interface Row {
  orderId: string;
  shop: string;
  /** The customer, or the courier for a run nobody picked up. */
  person: string;
  amount: number;
  minutes: number;
  /** What else to know about it: nobody in range, an incident reported. */
  note?: string;
}

export interface StuckOrdersProps {
  waiting: { alertAfterMin: number; cancelAfterMin: number; orders: StalledOrder[] } | null;
  /** Absent from a page written before late deliveries were listed. */
  lateDeliveries?: { alertAfterMin: number; remindAfterMin: number; deliveries: LateDelivery[] } | null;
  latePickups: { releaseAfterMin: number; pickups: LatePickup[] } | null;
  unanswered: { cancelAfterMin: number; orders: UnansweredOrder[] } | null;
}

export function StuckOrders({ waiting, lateDeliveries, latePickups, unanswered }: StuckOrdersProps) {
  useLocale();
  const [picked, setPicked] = useState<Kind | null>(null);
  const [expanded, setExpanded] = useState(false);

  // `||`, not `??`: an account deleted since keeps its orders with an empty name.
  const customer = (name: string | null) => name || t('orders.roles.customer');

  const rows: Record<Kind, Row[]> = {
    waiting: (waiting?.orders ?? []).map((o) => ({
      orderId: o.orderId,
      shop: o.vendorName,
      person: customer(o.customerName),
      amount: o.totalCad,
      minutes: o.waitingMin,
      // In the street with a courier who broke down: said first, it is why this one cannot wait.
      note: o.handover
        ? t('orders.list.waiting.handover')
        : o.offers === 0
          ? t('orders.list.waiting.noCourierInRange')
          : t('orders.list.waiting.couriersAsked', { count: o.offers }),
    })),
    lateDeliveries: (lateDeliveries?.deliveries ?? []).map((d) => ({
      orderId: d.orderId,
      shop: d.vendorName,
      person: d.courierName,
      amount: d.totalCad,
      minutes: d.lateMin,
      // What the customer said comes first: it is the reason to open this one now.
      note: d.handoverRequested
        ? t('orders.list.lateDeliveries.cannotGoOn')
        : d.customerReported
          ? t('orders.list.lateDeliveries.customerReported')
          : d.hasOpenIssue
          ? t('orders.list.latePickups.issueReported')
          : undefined,
    })),
    latePickups: (latePickups?.pickups ?? []).map((p) => ({
      orderId: p.orderId,
      shop: p.vendorName,
      person: p.courierName,
      amount: p.totalCad,
      minutes: p.lateMin,
      note: p.hasOpenIssue ? t('orders.list.latePickups.issueReported') : undefined,
    })),
    unanswered: (unanswered?.orders ?? []).map((o) => ({
      orderId: o.orderId,
      shop: o.vendorName,
      person: customer(o.customerName),
      amount: o.totalCad,
      minutes: o.waitingMin,
    })),
  };

  const present = KINDS.filter((kind) => rows[kind].length > 0);
  if (present.length === 0) return null;
  // The tab picked stays picked across the half-minute refresh — unless it emptied.
  const kind = picked && present.includes(picked) ? picked : present[0];
  const total = present.reduce((sum, k) => sum + rows[k].length, 0);
  const list = rows[kind];
  const shown = expanded ? list : list.slice(0, PREVIEW_ROWS);

  const explanation: Record<Kind, string> = {
    waiting: [
      t('orders.list.waiting.intro', { minutes: waiting?.alertAfterMin ?? 0 }),
      (waiting?.cancelAfterMin ?? 0) > 0
        ? t('orders.list.waiting.autoCancel', { minutes: waiting?.cancelAfterMin ?? 0 })
        : t('orders.list.autoCancelOff'),
    ].join(' '),
    // Nothing here is ever cancelled by a timer: the courier has the order.
    lateDeliveries: t('orders.list.lateDeliveries.explanation', { minutes: lateDeliveries?.alertAfterMin || lateDeliveries?.remindAfterMin || 0 }),
    latePickups:
      (latePickups?.releaseAfterMin ?? 0) > 0
        ? t('orders.list.latePickups.autoRelease', { minutes: latePickups?.releaseAfterMin ?? 0 })
        : t('orders.list.latePickups.autoReleaseOff'),
    unanswered:
      (unanswered?.cancelAfterMin ?? 0) > 0
        ? t('orders.list.unanswered.autoCancel', { minutes: unanswered?.cancelAfterMin ?? 0 })
        : t('orders.list.autoCancelOff'),
  };

  const aboutACourier = ABOUT_A_COURIER.includes(kind);
  const personHeader = aboutACourier ? t('orders.list.stuck.columns.courier') : t('orders.list.stuck.columns.customer');
  const ageHeader = aboutACourier ? t('orders.list.stuck.columns.late') : t('orders.list.stuck.columns.waiting');

  return (
    <Card as="section" className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 pt-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-terracotta-50 text-terracotta-700 dark:bg-terracotta-950 dark:text-terracotta-200">
            <TriangleAlert size={19} strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <Text as="h2" variant="subtitle">
              {t('orders.list.stuck.heading')}
            </Text>
            <Text variant="caption" tone="muted">
              {present.length > 1
                ? t('orders.list.stuck.summary', { count: total })
                : t(`orders.list.${kind}.title`, { count: list.length })}
            </Text>
          </div>
        </div>

        {present.length > 1 && (
          // Equal segments on a phone, label under icon and count; one row of pills from `sm` up.
          <div
            role="tablist"
            aria-label={t('orders.list.stuck.heading')}
            className="grid w-full auto-cols-fr grid-flow-col gap-1 rounded-2xl bg-muted p-1 sm:flex sm:w-auto sm:rounded-full"
          >
            {present.map((k) => {
              const Icon = KIND_ICON[k];
              const selected = k === kind;
              return (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  id={`stuck-tab-${k}`}
                  aria-selected={selected}
                  aria-controls="stuck-orders-panel"
                  title={t(`orders.list.${k}.title`, { count: rows[k].length })}
                  onClick={() => {
                    setPicked(k);
                    setExpanded(false);
                  }}
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-xl px-2 py-2 font-sans text-[0.75rem] font-medium leading-tight transition-colors sm:flex-row sm:gap-2 sm:rounded-full sm:px-3.5 sm:py-1.5 sm:text-[0.8125rem]',
                    selected ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    <Icon size={14} strokeWidth={2} />
                    <CountChip count={rows[k].length} selected={selected} className="sm:hidden" />
                  </span>
                  <span className="text-center">{t(`orders.list.stuck.tabs.${k}`)}</span>
                  <CountChip count={rows[k].length} selected={selected} className="hidden sm:inline-block" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="mx-5 mt-4 flex gap-2 rounded-xl bg-muted/60 px-3.5 py-2.5 text-muted-foreground">
        <Info size={14} strokeWidth={2} className="mt-[2px] shrink-0" />
        <Text variant="caption" tone="muted">
          {explanation[kind]}
        </Text>
      </div>

      <div role="tabpanel" id="stuck-orders-panel" aria-labelledby={present.length > 1 ? `stuck-tab-${kind}` : undefined} className="mt-3">
        <div className={cn(GRID, 'hidden border-b border-border pb-2 md:grid')} aria-hidden>
          <Text variant="label" tone="muted">{t('orders.list.stuck.columns.order')}</Text>
          <Text variant="label" tone="muted">{t('orders.list.stuck.columns.shop')}</Text>
          <Text variant="label" tone="muted">{personHeader}</Text>
          <Text variant="label" tone="muted" className="text-right">{t('orders.list.stuck.columns.amount')}</Text>
          <Text variant="label" tone="muted" className="text-right">{ageHeader}</Text>
          <span />
        </div>
        <ul className="divide-y divide-border">
          {shown.map((row) => (
            <li key={row.orderId}>
              <StuckRow row={row} />
            </li>
          ))}
        </ul>
      </div>

      {list.length > PREVIEW_ROWS && (
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          aria-expanded={expanded}
          className="flex w-full items-center justify-center gap-1.5 border-t border-border py-3 font-sans text-[0.8125rem] font-semibold text-primary transition-colors hover:bg-muted/60"
        >
          {expanded ? t('orders.list.stuck.showLess') : t('orders.list.stuck.showAll', { count: list.length })}
          <ChevronDown size={15} className={cn('transition-transform', expanded && 'rotate-180')} />
        </button>
      )}
    </Card>
  );
}

/** Order, shop, person, amount, wait, arrow — the same columns in the header and every row. */
const GRID =
  'grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-x-4 px-5 md:grid-cols-[88px_minmax(0,1.2fr)_minmax(0,1.2fr)_96px_88px_16px]';

function StuckRow({ row }: { row: Row }) {
  useLocale();
  const ref = `#${row.orderId.slice(0, 8)}`;
  const amount = formatCad(row.amount);
  const note = row.note ? <NoteBadge>{row.note}</NoteBadge> : null;
  return (
    <Link
      href={`/orders/${row.orderId}`}
      aria-label={`${ref} · ${row.shop} · ${row.person} · ${amount} · ${ageLabel(row.minutes)}`}
      className={cn(GRID, 'grid py-3 transition-colors hover:bg-muted/60')}
    >
      {/* A phone has room for one column: the order in two lines. */}
      <div className="min-w-0 md:hidden">
        <p className="truncate font-sans text-[0.875rem] font-semibold">
          {ref} <span className="font-medium text-muted-foreground">· {row.shop}</span>
        </p>
        <p className="truncate font-sans text-[0.75rem] text-muted-foreground">
          {row.person} · {amount}
        </p>
        {note && <div className="mt-1">{note}</div>}
      </div>

      <span className="hidden font-sans text-[0.875rem] font-semibold tabular md:block">{ref}</span>
      <span className="hidden truncate font-sans text-[0.875rem] font-medium md:block">{row.shop}</span>
      <span className="hidden min-w-0 items-center gap-2 md:flex">
        <span className="truncate font-sans text-[0.875rem] text-muted-foreground">{row.person}</span>
        {note}
      </span>
      <span className="hidden text-right font-sans text-[0.875rem] font-semibold tabular md:block">{amount}</span>
      <span className="justify-self-end">
        <AgeBadge minutes={row.minutes} />
      </span>
      <ChevronRight size={16} className="text-muted-foreground" aria-hidden />
    </Link>
  );
}

/** Red once it has been a day: past that the timers have given up and only a person will act. */
function AgeBadge({ minutes }: { minutes: number }) {
  useLocale();
  const old = minutes >= DAY_MIN;
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-sm px-2 py-1 font-sans text-[0.75rem] font-bold leading-none tabular whitespace-nowrap',
        old
          ? 'bg-destructive/10 text-destructive dark:bg-destructive/20'
          : 'bg-mustard-50 text-mustard-800 dark:bg-mustard-950 dark:text-mustard-200'
      )}
    >
      {ageLabel(minutes)}
    </span>
  );
}

function CountChip({ count, selected, className }: { count: number; selected: boolean; className?: string }) {
  useLocale();
  return (
    <span
      className={cn(
        'min-w-[1.375rem] rounded-full px-1.5 py-px text-center text-[0.6875rem] font-bold tabular',
        selected ? 'bg-terracotta-600 text-white' : 'bg-card text-muted-foreground',
        className
      )}
    >
      {count}
    </span>
  );
}

function NoteBadge({ children }: { children: React.ReactNode }) {
  useLocale();
  return (
    <span className="inline-flex shrink-0 items-center rounded-sm bg-neutral-100 px-1.5 py-0.5 font-sans text-[0.6875rem] font-semibold leading-tight text-neutral-700 whitespace-nowrap dark:bg-neutral-800 dark:text-neutral-300">
      {children}
    </span>
  );
}

/** « 25 min », « 3 h 10 », « 4 j » — how long an order has been waiting, at the size that matters. */
function ageLabel(minutes: number): string {
  if (minutes < 60) return t('common.time.minutes', { count: minutes });
  if (minutes < DAY_MIN) return t('orders.list.waitHours', { hours: Math.floor(minutes / 60), minutes: String(minutes % 60).padStart(2, '0') });
  return t('common.time.days', { count: Math.floor(minutes / DAY_MIN) });
}
