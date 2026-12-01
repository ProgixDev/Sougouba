'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Ban, Package, Search, ShoppingCart, Wallet } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/data/StatusBadge';
import { DataTable, type Column } from '@/components/data/DataTable';
import { StuckOrders } from '@/components/orders/StuckOrders';
import { ExportButton } from '@/components/data/ExportButton';
import { csvDate, type CsvColumn } from '@/lib/csv';
import { Avatar, BarSeries, Breakdown, CHART, KpiCard, KpiGrid, PageHeader, SectionCard } from '@/components/insights/Insights';
import { getOrderInsights, shortDay, type OrderInsights } from '@/lib/api/insights';
import { listLateDeliveries, listLatePickups, listOrders, listOrdersAwaitingShop, listOrdersWaitingForCourier } from '@/lib/api/orders';
import { STAFF_REFRESH_MS, useLiveRefresh } from '@/lib/useLiveRefresh';
import { useDebounced, usePagedList } from '@/lib/usePagedList';
import { useToast } from '@/components/Toast';
import { orderStatusMeta } from '@/lib/statusMeta';
import { cn } from '@/lib/cn';
import { formatCad, formatDateTime, formatNumber } from '@/lib/format';
import { t, lazy, useLocale } from '@/lib/i18n';
import type { AdminOrderListItem, OrderStatus } from '@/lib/types';

const STATUS_OPTIONS: { value: OrderStatus | 'all'; label: string }[] = lazy(() => ([
  { value: 'all', label: t('orders.list.filters.allStatuses') },
  { value: 'pending', label: orderStatusMeta('pending').label },
  { value: 'confirmed', label: orderStatusMeta('confirmed').label },
  { value: 'preparing', label: orderStatusMeta('preparing').label },
  { value: 'ready', label: orderStatusMeta('ready').label },
  { value: 'out_for_delivery', label: orderStatusMeta('out_for_delivery').label },
  { value: 'delivered', label: orderStatusMeta('delivered').label },
  { value: 'cancelled', label: orderStatusMeta('cancelled').label },
]));

export default function OrdersPage() {
  useLocale();
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState<OrderStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [insights, setInsights] = useState<OrderInsights | null>(null);
  const [waiting, setWaiting] = useState<Awaited<ReturnType<typeof listOrdersWaitingForCourier>> | null>(null);
  const [unanswered, setUnanswered] = useState<Awaited<ReturnType<typeof listOrdersAwaitingShop>> | null>(null);
  const [latePickups, setLatePickups] = useState<Awaited<ReturnType<typeof listLatePickups>> | null>(null);
  const [lateDeliveries, setLateDeliveries] = useState<Awaited<ReturnType<typeof listLateDeliveries>> | null>(null);

  /**
   * The three panels of orders that are stuck — the part of this page that is
   * about right now. Each read stands alone: one that fails leaves its panel as
   * it was and does not hold back the others.
   */
  const loadStuck = useCallback(
    () =>
      Promise.all([
        // Orders that are packed and that nobody is carrying. An older API has no
        // such route; the card then simply does not appear.
        listOrdersWaitingForCourier()
          .then(setWaiting)
          .catch(() => undefined),
        // And the ones a shop never answered, that the timer did not cancel.
        listOrdersAwaitingShop()
          .then(setUnanswered)
          .catch(() => undefined),
        // And the runs a courier accepted and never came for.
        listLatePickups()
          .then(setLatePickups)
          .catch(() => undefined),
        // And the deliveries in progress that are past their estimated arrival.
        listLateDeliveries()
          .then(setLateDeliveries)
          .catch(() => undefined),
      ]),
    []
  );

  useEffect(() => {
    getOrderInsights()
      .then(setInsights)
      .catch(() => undefined);
    void loadStuck();
  }, [loadStuck]);

  // Debounced, because this reaches the network on every keystroke and the
  // API allows 120 requests a minute per account.
  const debouncedSearch = useDebounced(search);

  // Newest first by default; filtered, searched, sorted and cut into pages by the API.
  const list = usePagedList<AdminOrderListItem>(
    ({ offset, limit, sort }) =>
      listOrders(
        { status: status === 'all' ? undefined : status, search: debouncedSearch },
        { offset, limit, sort: sort?.key, dir: sort?.dir }
      ),
    `${status}|${debouncedSearch}`
  );
  useEffect(() => {
    if (list.error) toast('error', list.error);
  }, [list.error, toast]);

  // Kept current while the page is open: every half minute the list is read
  // again, with the rows left on screen, and so are the stuck orders above it
  // — an order nobody is carrying is the thing an administrator has this page
  // open for. The figures are for a period and wait for a reload.
  useLiveRefresh(() => Promise.all([list.refresh(), loadStuck()]), { everyMs: STAFF_REFRESH_MS });

  const columns: Column<AdminOrderListItem>[] = [
    { key: 'id', header: t('orders.list.columns.order'), render: (o) => <Text variant="body" className="font-semibold">#{o.id.slice(0, 8)}</Text> },
    { key: 'customer', header: t('orders.list.columns.customer'), sortable: true, render: (o) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={o.customerName ?? '?'} size={30} />
          <Text variant="body">{o.customerName ?? '—'}</Text>
        </div>
      ) },
    { key: 'vendor', header: t('orders.list.columns.shop'), render: (o) => <Text variant="body">{o.vendorName}</Text> },
    {
      key: 'created_at',
      header: t('orders.list.columns.date'),
      sortable: true,
      render: (o) => (
        <Text variant="body" tone="muted">
          {formatDateTime(o.createdAt)}
        </Text>
      ),
    },
    {
      key: 'total',
      header: t('orders.list.columns.total'),
      sortable: true,
      className: 'text-right',
      render: (o) => {
        const refunded = refundedCad(o);
        return (
          <div className="flex flex-col items-end">
            <Text
              variant="body"
              className={cn('tabular text-right font-semibold', refunded >= o.totalCad - 0.005 && 'text-muted-foreground line-through')}
            >
              {formatCad(o.totalCad)}
            </Text>
            {refunded > 0 && (
              <Text variant="caption" className="tabular whitespace-nowrap font-semibold text-forest-700 dark:text-forest-300">
                {t('orders.list.refund.amount', { amount: formatCad(refunded) })}
              </Text>
            )}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: t('orders.list.columns.status'),
      render: (o) => {
        const meta = orderStatusMeta(o.status);
        const refunded = refundedCad(o);
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge label={meta.label} tone={meta.tone} />
            {refunded > 0 && (
              <Badge tone="success" variant="solid">
                {refunded >= o.totalCad - 0.005 ? t('orders.list.refund.full') : t('orders.list.refund.partial')}
              </Badge>
            )}
          </div>
        );
      },
    },
  ];

  const csvColumns: CsvColumn<AdminOrderListItem>[] = [
    { header: t('orders.list.columns.order'), value: (o) => o.id },
    { header: t('orders.list.columns.date'), value: (o) => csvDate(o.createdAt) },
    { header: t('orders.list.columns.status'), value: (o) => orderStatusMeta(o.status).label },
    { header: t('orders.list.columns.customer'), value: (o) => o.customerName },
    { header: t('orders.list.columns.shop'), value: (o) => o.vendorName },
    { header: t('orders.list.csv.type'), value: (o) => (o.vendorType === 'restaurant' ? t('common.vendorType.restaurant') : t('common.vendorType.grocery')) },
    { header: t('orders.list.csv.courier'), value: (o) => o.courierName },
    { header: t('orders.list.csv.subtotal'), value: (o) => o.subtotalCad },
    { header: t('orders.list.csv.total'), value: (o) => o.totalCad },
    { header: t('orders.list.csv.refundedOn'), value: (o) => csvDate(o.refundedAt) },
    { header: t('orders.list.csv.refundAmount'), value: (o) => o.refundAmountCad },
    { header: t('orders.list.csv.dispute'), value: (o) => o.hasDispute },
    { header: t('orders.list.csv.courierIssue'), value: (o) => o.hasCourierIssue },
  ];

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <PageHeader
        icon={Package}
        title={t('orders.list.title')}
        description={t('orders.list.description')}
        actions={
          <ExportButton
            name="commandes"
            columns={csvColumns}
            sort={list.sort ? { sort: list.sort.key, dir: list.sort.dir } : undefined}
            fetchPage={(page) => listOrders({ status: status === 'all' ? undefined : status, search: debouncedSearch }, page)}
          />
        }
      />

      <StuckOrders waiting={waiting} lateDeliveries={lateDeliveries} latePickups={latePickups} unanswered={unanswered} />

      <KpiGrid>
        <KpiCard
          loading={!insights}
          icon={ShoppingCart}
          label={t('orders.list.kpis.orders30')}
          value={String(insights?.orders30 ?? 0)}
          hint={t('orders.list.kpis.ordersHint', { today: insights?.today ?? 0, active: insights?.active ?? 0 })}
        />
        <KpiCard
          loading={!insights}
          icon={Wallet}
          tone="forest"
          label={t('orders.list.kpis.gmv30')}
          value={formatCad(insights?.gmv30 ?? 0)}
          hint={t('orders.list.kpis.avgBasket', { amount: insights?.avgBasket ? formatCad(insights.avgBasket) : '—' })}
        />
        <KpiCard
          loading={!insights}
          icon={AlertCircle}
          tone="mustard"
          label={t('orders.list.kpis.unassigned')}
          value={String(insights?.unassigned ?? 0)}
          hint={t('orders.list.kpis.unassignedHint')}
        />
        <KpiCard
          loading={!insights}
          icon={Ban}
          tone="terracotta"
          label={t('orders.list.kpis.cancelRate30')}
          // The API sends a percentage with one decimal (« 4.2 »); `Intl` wants the fraction.
          value={insights?.cancelRate !== null && insights?.cancelRate !== undefined ? formatNumber(insights.cancelRate / 100, { style: 'percent', maximumFractionDigits: 1 }) : '—'}
          hint={t('orders.list.kpis.refunded', { amount: formatCad(insights?.refunded30 ?? 0) })}
        />
      </KpiGrid>

      {insights && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <SectionCard title={t('orders.list.charts.gmvByDay')} subtitle={t('orders.list.charts.gmvByDayHint')} className="lg:col-span-2">
            <BarSeries
              data={insights.byDay.map((d) => ({ label: shortDay(d.date), value: Number(d.gmv) }))}
              format={(v) => formatCad(v)}
              color={CHART.forestDeep}
              height={200}
            />
          </SectionCard>
          <SectionCard title={t('orders.list.charts.byStatus')} subtitle={t('orders.list.charts.byStatusHint')}>
            <Breakdown
              items={[
                { label: t('orders.list.charts.delivered'), value: insights.byStatus.delivered ?? 0 },
                { label: t('orders.list.charts.outForDelivery'), value: insights.byStatus.out_for_delivery ?? 0 },
                {
                  label: t('orders.list.charts.preparing'),
                  value: (insights.byStatus.pending ?? 0) + (insights.byStatus.confirmed ?? 0) + (insights.byStatus.preparing ?? 0) + (insights.byStatus.ready ?? 0),
                },
                { label: t('orders.list.charts.cancelled'), value: insights.byStatus.cancelled ?? 0 },
              ]}
            />
          </SectionCard>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as OrderStatus | 'all')}
          className="cursor-pointer rounded-full border border-border bg-card px-4 py-2 font-sans text-[0.8125rem] font-medium text-foreground outline-none"
        >
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <div className="flex w-full items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-muted-foreground sm:w-auto">
          <Search size={15} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('orders.list.filters.searchPlaceholder')}
            className="w-full min-w-0 bg-transparent font-sans sm:w-56 text-[0.8125rem] text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>
      </div>

      <Card elevated>
        <DataTable
          columns={columns}
          rows={list.rows ?? []}
          keyField={(o) => o.id}
          onRowClick={(o) => router.push(`/orders/${o.id}`)}
          loading={list.rows === null}
          server={{
            page: list.page,
            pageSize: list.pageSize,
            total: list.total,
            onPage: list.setPage,
            onPageSize: list.setPageSize,
            sort: list.sort,
            onSort: list.setSort,
          }}
          emptyIcon={Package}
          emptyTitle={t('orders.list.empty.title')}
          emptyDescription={t('orders.list.empty.description')}
        />
      </Card>
    </div>
  );
}

/** What a row's refund amounts to — 0 when none was sent; an amount the API left out means the whole order. */
function refundedCad(o: AdminOrderListItem): number {
  return o.refundedAt ? (o.refundAmountCad ?? o.totalCad) : 0;
}
