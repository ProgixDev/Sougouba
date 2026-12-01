'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bike, Radio, Search, Star, Timer } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { StatusBadge } from '@/components/data/StatusBadge';
import { DataTable, type Column } from '@/components/data/DataTable';
import { Avatar, BarSeries, Breakdown, KpiCard, KpiGrid, PageHeader, Ranking, SectionCard } from '@/components/insights/Insights';
import { listCourierChanges, listCouriers } from '@/lib/api/couriers';
import { STAFF_REFRESH_MS, useLiveRefresh } from '@/lib/useLiveRefresh';
import { useDebounced, usePagedList } from '@/lib/usePagedList';
import { getCourierInsights, shortDay, type CourierInsights } from '@/lib/api/insights';
import { courierStatusMeta, VEHICLE_LABELS } from '@/lib/statusMeta';
import { formatCad, formatDate, formatNumber } from '@/lib/format';
// `translate`, not `t`: this page already names its loop variables `t`.
import { t as translate, lazy, useLocale } from '@/lib/i18n';
import type { AdminCourierChange, AdminCourierListItem, AdminCourierStatus } from '@/lib/types';

const TABS: { key: AdminCourierStatus; label: string }[] = lazy(() => ([
  { key: 'pending', label: translate('couriers.list.statuses.pending') },
  // Sent back to the courier with something to fix: out of the queue until they resend it.
  { key: 'changes_requested', label: translate('couriers.list.statuses.changes_requested') },
  { key: 'approved', label: translate('couriers.list.statuses.approved') },
  { key: 'suspended', label: translate('couriers.list.statuses.suspended') },
  // Terminal in the API, and invisible in the mock, which folded it into
  // "suspended" — every refused application was hidden from the back office.
  { key: 'rejected', label: translate('couriers.list.statuses.rejected') },
]));

export default function CouriersPage() {
  useLocale();
  const router = useRouter();
  // `changes`: not a status of a file — approved couriers who asked for theirs to be changed.
  const [tab, setTab] = useState<AdminCourierStatus | 'changes'>('pending');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search);

  const [insights, setInsights] = useState<CourierInsights | null>(null);

  useEffect(() => {
    getCourierInsights()
      .then(setInsights)
      .catch(() => undefined);
  }, []);

  // One page at a time from the database — filtered, searched and sorted there.
  const status: AdminCourierStatus = tab === 'changes' ? 'approved' : tab;
  const list = usePagedList<AdminCourierListItem>(
    ({ offset, limit, sort }) =>
      listCouriers({ status, search: debouncedSearch }, { offset, limit, sort: sort?.key, dir: sort?.dir }),
    `${status}|${debouncedSearch}`
  );
  // The changes couriers asked to their approved files, waiting — read whatever
  // the tab, for its count: it is a queue like the files waiting.
  const changes = usePagedList<AdminCourierChange>(({ offset, limit }) => listCourierChanges({ offset, limit }), 'changes');
  // Kept current while the page is open: read again every half minute, with
  // the rows left on screen. A queue someone is working should not need a reload
  // to show what joined it.
  useLiveRefresh(list.refresh, { everyMs: STAFF_REFRESH_MS });
  useLiveRefresh(changes.refresh, { everyMs: STAFF_REFRESH_MS });
  // Tab counts are whole-table counts, not the current page's.
  const counts: Record<string, number> = insights?.byStatus ?? {};

  const columns: Column<AdminCourierListItem>[] = [
    {
      key: 'name',
      header: translate('couriers.list.columns.courier'),
      sortable: true,
      render: (c) => (
        <div className="flex items-center gap-3">
          <Avatar name={c.fullName} src={c.avatarUrl} />
          <Text variant="body" className="font-semibold">
            {c.fullName}
          </Text>
        </div>
      ),
    },
    { key: 'vehicle', header: translate('couriers.list.columns.vehicle'), render: (c) => <Text variant="body">{VEHICLE_LABELS[c.vehicle]}</Text> },
    { key: 'city', header: translate('couriers.list.columns.city'), sortable: true, render: (c) => <Text variant="body">{c.city}</Text> },
    {
      key: 'date',
      header: translate('couriers.list.columns.joined'),
      sortable: true,
      render: (c) => (
        <Text variant="body" tone="muted">
          {formatDate(c.joinedAt)}
        </Text>
      ),
    },
    {
      key: 'status',
      header: translate('couriers.list.columns.status'),
      render: (c) => {
        const meta = courierStatusMeta(c.status);
        return <StatusBadge label={meta.label} tone={meta.tone} />;
      },
    },
  ];

  // What each waiting request is about, in a few words: the fields it moves, or « documents » when it only sends papers.
  const changeColumns: Column<AdminCourierChange>[] = [
    {
      key: 'courier',
      header: translate('couriers.list.columns.courier'),
      render: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.courierName} />
          <Text variant="body" className="font-semibold">
            {r.courierName}
          </Text>
        </div>
      ),
    },
    {
      key: 'what',
      header: translate('couriers.changes.columns.what'),
      render: (r) => (
        <Text variant="body">
          {r.changed.includes('vehicle')
            ? `${VEHICLE_LABELS[(r.previous.vehicle ?? r.requested.vehicle) as keyof typeof VEHICLE_LABELS]} → ${VEHICLE_LABELS[r.requested.vehicle]}`
            : r.changed.length > 0
              ? r.changed.map((field) => translate(`couriers.changes.fields.${field}`)).join(', ')
              : translate('couriers.changes.papersOnlyShort')}
        </Text>
      ),
    },
    {
      key: 'papers',
      header: translate('couriers.changes.columns.papers'),
      render: (r) => (
        <Text variant="body" tone="muted">
          {r.documents.length}
        </Text>
      ),
    },
    {
      key: 'date',
      header: translate('couriers.changes.columns.asked'),
      render: (r) => (
        <Text variant="body" tone="muted">
          {formatDate(r.createdAt)}
        </Text>
      ),
    },
  ];

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <PageHeader icon={Bike} title={translate('couriers.list.title')} description={translate('couriers.list.description')} />

      <KpiGrid>
        <KpiCard
          loading={!insights}
          icon={Radio}
          label={translate('couriers.list.kpi.online')}
          value={String(insights?.online ?? 0)}
          hint={translate('couriers.list.kpi.onlineHint', { count: insights?.byStatus.approved ?? 0 })}
        />
        <KpiCard
          loading={!insights}
          icon={Bike}
          tone="forest"
          label={translate('couriers.list.kpi.deliveries')}
          value={String(insights?.deliveries30 ?? 0)}
          hint={translate('couriers.list.kpi.deliveriesHint', { amount: formatCad(insights?.earnings30 ?? 0) })}
        />
        <KpiCard
          loading={!insights}
          icon={Timer}
          tone="mustard"
          label={translate('couriers.list.kpi.deliveryTime')}
          value={insights?.avgDeliveryMinutes ? translate('common.time.minutes', { count: Math.round(insights.avgDeliveryMinutes) }) : '—'}
          hint={translate('couriers.list.kpi.deliveryTimeHint')}
        />
        <KpiCard
          loading={!insights}
          icon={Star}
          tone="terracotta"
          label={translate('couriers.list.kpi.rating')}
          value={insights?.avgRating ? `${formatNumber(insights.avgRating)} / 5` : '—'}
          hint={translate('couriers.list.kpi.ratingHint', { count: insights?.byStatus.pending ?? 0 })}
        />
      </KpiGrid>

      {insights && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <SectionCard title={translate('couriers.list.byDay.title')} subtitle={translate('couriers.list.byDay.subtitle')}>
            <BarSeries data={insights.deliveriesByDay.map((d) => ({ label: shortDay(d.date), value: d.count }))} />
          </SectionCard>
          <SectionCard title={translate('couriers.list.fleet.title')} subtitle={translate('couriers.list.fleet.subtitle')}>
            <Breakdown
              items={[
                { label: translate('status.vehicle.bike'), value: insights.byVehicle.bike ?? 0 },
                { label: translate('status.vehicle.scooter'), value: insights.byVehicle.scooter ?? 0 },
                { label: translate('status.vehicle.car'), value: insights.byVehicle.car ?? 0 },
              ]}
            />
          </SectionCard>
          <SectionCard title={translate('couriers.list.top.title')} subtitle={translate('couriers.list.top.subtitle')}>
            <Ranking
              items={insights.top.map((t) => ({
                id: t.id,
                label: t.name,
                value: t.deliveries,
                display: translate('couriers.list.top.value', { count: t.deliveries }),
                href: `/couriers/${t.id}`,
              }))}
            />
          </SectionCard>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 rounded-full border border-border bg-card p-1">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`cursor-pointer rounded-full px-4 py-1.5 font-sans text-[0.8125rem] font-semibold transition-colors ${
                tab === t.key ? 'bg-forest-600 text-white' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label} ({counts[t.key] ?? 0})
            </button>
          ))}
          <button
            onClick={() => setTab('changes')}
            data-tab="changes"
            className={`cursor-pointer rounded-full px-4 py-1.5 font-sans text-[0.8125rem] font-semibold transition-colors ${
              tab === 'changes' ? 'bg-forest-600 text-white' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {translate('couriers.changes.tab')} ({changes.total})
          </button>
        </div>
        <div className="flex w-full items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-muted-foreground sm:w-auto">
          <Search size={15} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={translate('couriers.list.searchPlaceholder')}
            className="w-full min-w-0 bg-transparent font-sans sm:w-56 text-[0.8125rem] text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>
      </div>

      {tab === 'changes' ? (
        <Card elevated>
          <DataTable
            columns={changeColumns}
            rows={changes.rows ?? []}
            keyField={(r) => r.id}
            onRowClick={(r) => router.push(`/couriers/${r.courierId}`)}
            loading={changes.rows === null}
            server={{
              page: changes.page,
              pageSize: changes.pageSize,
              total: changes.total,
              onPage: changes.setPage,
              onPageSize: changes.setPageSize,
              // No column sorts: the queue reads oldest first, as the server sends it.
              sort: changes.sort,
              onSort: changes.setSort,
            }}
            emptyIcon={Bike}
            emptyTitle={translate('couriers.changes.emptyTitle')}
            emptyDescription={translate('couriers.changes.emptyDescription')}
          />
        </Card>
      ) : (
      <Card elevated>
        <DataTable
          columns={columns}
          rows={list.rows ?? []}
          keyField={(c) => c.id}
          onRowClick={(c) => router.push(`/couriers/${c.id}`)}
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
          emptyIcon={Bike}
          emptyTitle={translate('couriers.list.emptyTitle')}
          emptyDescription={translate('couriers.list.emptyDescription')}
        />
      </Card>
      )}
    </div>
  );
}
