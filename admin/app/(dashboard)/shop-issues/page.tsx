'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Flag } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { StatusBadge } from '@/components/data/StatusBadge';
import { DataTable, type Column } from '@/components/data/DataTable';
import { PageHeader } from '@/components/insights/Insights';
import { listShopIssues } from '@/lib/api/shopIssues';
import { courierIssueStatusMeta, SHOP_ISSUE_REASON_LABELS } from '@/lib/statusMeta';
import { timeAgo } from '@/lib/format';
import { t as translate, lazy, useLocale } from '@/lib/i18n';
import type { AdminShopIssue, CourierIssueStatus } from '@/lib/types';
import { STAFF_REFRESH_MS, useLiveRefresh } from '@/lib/useLiveRefresh';
import { usePagedList } from '@/lib/usePagedList';

const TABS: { key: CourierIssueStatus | 'all'; label: string }[] = lazy(() => ([
  { key: 'open', label: translate('shopIssues.list.tabs.open') },
  { key: 'resolved', label: translate('shopIssues.list.tabs.resolved') },
  { key: 'all', label: translate('shopIssues.list.tabs.all') },
]));

/**
 * What shops reported on their orders — the couriers' queue, for shops. A shop
 * could answer a customer's dispute but had nowhere to open one of its own: a
 * courier who never came, a customer, a refund it contests.
 */
export default function ShopIssuesPage() {
  useLocale();
  const router = useRouter();
  const [tab, setTab] = useState<CourierIssueStatus | 'all'>('open');

  // Oldest first by default — a queue is worked from the front. One page at a time from the database.
  const list = usePagedList<AdminShopIssue>(
    ({ offset, limit, sort }) => listShopIssues(tab === 'all' ? undefined : tab, { offset, limit, dir: sort?.dir }),
    tab
  );
  // Kept current while the page is open, like the other queues.
  useLiveRefresh(list.refresh, { everyMs: STAFF_REFRESH_MS });

  const columns: Column<AdminShopIssue>[] = [
    { key: 'orderId', header: translate('shopIssues.list.columns.order'), render: (i) => <Text variant="body" className="font-semibold">#{i.orderId.slice(0, 8)}</Text> },
    { key: 'vendorName', header: translate('shopIssues.list.columns.shop'), render: (i) => <Text variant="body">{i.vendorName}</Text> },
    { key: 'reason', header: translate('shopIssues.list.columns.reason'), render: (i) => <Text variant="body">{SHOP_ISSUE_REASON_LABELS[i.reason] ?? i.reason}</Text> },
    { key: 'courierName', header: translate('shopIssues.list.columns.courier'), render: (i) => <Text variant="body" tone={i.courierName ? undefined : 'muted'}>{i.courierName ?? '—'}</Text> },
    {
      key: 'at',
      header: translate('shopIssues.list.columns.reported'),
      sortable: true,
      render: (i) => (
        <Text variant="body" tone="muted">
          {timeAgo(i.at)}
        </Text>
      ),
    },
    {
      key: 'status',
      header: translate('shopIssues.list.columns.status'),
      render: (i) => {
        const meta = courierIssueStatusMeta(i.status);
        // Open, and the team has written last: nothing to do here until the shop answers.
        if (i.status === 'open' && i.awaitingShop) return <StatusBadge label={translate('shopIssues.list.awaitingShop')} tone="neutral" />;
        return <StatusBadge label={i.status === 'resolved' ? translate('shopIssues.list.tabs.resolved') : meta.label} tone={meta.tone} />;
      },
    },
  ];

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <PageHeader icon={Flag} title={translate('shopIssues.list.title')} description={translate('shopIssues.list.description')} />

      <div className="flex flex-wrap gap-1.5 rounded-full border border-border bg-card p-1 w-fit">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`cursor-pointer rounded-full px-4 py-1.5 font-sans text-[0.8125rem] font-semibold transition-colors ${
              tab === t.key ? 'bg-forest-600 text-white' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <Card elevated>
        <DataTable
          columns={columns}
          rows={list.rows ?? []}
          keyField={(i) => i.orderId}
          onRowClick={(i) => router.push(`/shop-issues/${i.orderId}`)}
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
          emptyIcon={Flag}
          emptyTitle={translate('shopIssues.list.empty.title')}
          emptyDescription={translate('shopIssues.list.empty.description')}
        />
      </Card>
    </div>
  );
}
